const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { createDrive } = require('../lib/drive');
const { createStore } = require('../lib/store');
const { createFakeGoogle } = require('./fake-google');

const LINK = 'https://drive.google.com/drive/folders/rootfolder01?usp=sharing';

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rectify-'));
  const google = createFakeGoogle();
  const server = http.createServer(createApp({ drive: createDrive({}, google.fetchImpl), store: createStore(dir, 2000) }));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  async function as(role) {
    const signIn = await fetch(base + 'session', { method: 'POST', headers: { 'X-Rectify': '1' }, body: JSON.stringify({ role }) });
    const cookie = signIn.headers.get('set-cookie').split(';')[0];
    return async (method, url, body) => {
      const res = await fetch(base + url, { method, headers: { cookie, 'X-Rectify': '1' }, body: typeof body === 'object' ? JSON.stringify(body) : body });
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data, headers: res.headers };
    };
  }
  const users = { lta: await as('lta'), contractor: await as('contractor'), operator: await as('operator'), admin: await as('admin') };
  return { ...users, base, google, dir };
}

async function connectAndOpen(lta) {
  const { data: { source } } = await lta('POST', 'sources', { link: LINK, contract: 'T301' });
  await lta('GET', `sources/${source.id}/items`);
  await lta('GET', `sources/${source.id}/items?folder=commentfold01`);
  return source;
}

test('each role can do exactly what it should', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  const { data: { document } } = await app.lta('POST', `sources/${source.id}/import`, { itemId: 'registerxls01', section: 'b2' });
  const expected = {
    //            connect browse import upload release
    lta:        [409, 200, 200, 200, 200],
    admin:      [409, 200, 200, 200, 403],
    contractor: [409, 200, 200, 200, 403],
    operator:   [403, 403, 403, 403, 403]
  };
  for (const [role, statuses] of Object.entries(expected)) {
    const call = app[role];
    const actual = [
      await call('POST', 'sources', { link: LINK, contract: 'T301' }),
      await call('GET', `sources/${source.id}/items`),
      await call('POST', `sources/${source.id}/import`, { itemId: 'registerxls01', section: 'b2' }),
      await call('POST', `documents?section=b3&contract=T301&title=${role}.txt`, 'hello'),
      await call('POST', `documents/${document.id}/release`, { released: false })
    ].map(r => r.status);
    assert.deepEqual(actual, statuses, role);
  }
  assert.equal((await app.contractor('DELETE', `sources/${source.id}`)).status, 403);
  assert.equal((await app.admin('DELETE', `sources/${source.id}`)).status, 200);
});

test('the operator sees a file only while it is released', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  const { data: { document } } = await app.contractor('POST', `sources/${source.id}/import`, { itemId: 'registerxls01', section: 'b2' });
  assert.equal(document.location, 'Depot Operator/1.HOTO comment sheets/');
  const visible = async () => (await app.operator('GET', 'documents')).data.documents.length;
  assert.equal(await visible(), 0);
  assert.equal((await app.operator('GET', `documents/${document.id}/file`)).status, 404);
  await app.lta('POST', `documents/${document.id}/release`, { released: true });
  assert.equal(await visible(), 1);
  const file = await app.operator('GET', `documents/${document.id}/file`);
  assert.equal(file.data, 'PK register v1');
  assert.match(file.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Depot%20HOTO%20register\.xlsx$/);
  await app.lta('POST', `documents/${document.id}/release`, { released: false });
  assert.equal(await visible(), 0);
});

test('contracts are kept apart', async t => {
  const app = await setup(t);
  assert.equal((await app.lta('POST', 'sources', { link: LINK, contract: 'T302' })).status, 403);
  const { data: { source } } = await app.admin('POST', 'sources', { link: LINK, contract: 'T302' });
  await app.admin('GET', `sources/${source.id}/items`);
  await app.admin('GET', `sources/${source.id}/items?folder=commentfold01`);
  const { data: { document } } = await app.admin('POST', `sources/${source.id}/import`, { itemId: 'registerpdf01', section: 'b2' });
  for (const role of ['lta', 'contractor']) {
    assert.equal((await app[role]('GET', 'sources')).data.sources.length, 0);
    assert.equal((await app[role]('GET', `sources/${source.id}/items`)).status, 404);
  }
  for (const role of ['lta', 'contractor', 'operator']) {
    assert.equal((await app[role]('GET', 'documents')).data.documents.length, 0);
    assert.equal((await app[role]('GET', `documents/${document.id}/file`)).status, 404);
  }
  assert.equal((await app.contractor('POST', 'documents?section=b3&contract=T302&title=a.txt', 'x')).status, 403);
});

test('a connected folder cannot be used to reach other folders or files', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  assert.equal((await app.lta('GET', `sources/${source.id}/items?folder=otherfolder01`)).status, 404);
  assert.equal((await app.lta('POST', `sources/${source.id}/import`, { itemId: 'secretfile001', section: 'b2' })).status, 404);
  assert.ok(!app.google.calls.some(c => /otherfolder|secretfile/.test(c)));
});

test('re-importing detects unchanged files and new revisions', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  const run = async () => (await app.lta('POST', `sources/${source.id}/import`, { itemId: 'registerxls01', section: 'b2' })).data;
  const first = await run();
  await app.lta('POST', `documents/${first.document.id}/release`, { released: true });
  assert.equal(first.status, 'added');
  assert.equal((await run()).status, 'unchanged');
  app.google.contents.registerxls01 = 'PK register v2';
  const revised = await run();
  assert.equal(revised.status, 'revised');
  assert.equal(revised.document.revision, 2);
  assert.equal(revised.document.released, false);
  assert.equal(fs.readdirSync(path.join(app.dir, 'files')).length, 2);
});

test('failures are explained and leave nothing behind', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  const huge = await app.lta('POST', `sources/${source.id}/import`, { itemId: 'hugefile00001', section: 'b2' });
  assert.equal(huge.data.code, 'TOO_LARGE');
  assert.equal((await app.lta('POST', `sources/${source.id}/import`, { itemId: 'blockedfile01', section: 'b2' })).data.code, 'DOWNLOAD_REFUSED');
  const priv = await app.lta('POST', 'sources', { link: 'https://drive.google.com/drive/folders/privatefold01', contract: 'T301' });
  assert.equal(priv.data.code, 'NOT_SHARED');
  assert.equal(fs.readdirSync(path.join(app.dir, 'files')).length, 0);
});

test('refuses signed-out and forged requests', async t => {
  const app = await setup(t);
  assert.equal((await fetch(app.base + 'documents')).status, 401);
  assert.equal((await fetch(app.base + 'sources', { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await fetch(app.base + 'session', { method: 'POST', headers: { 'X-Rectify': '1' }, body: '{"role":"constructor"}' })).status, 400);
  assert.equal((await fetch(app.base + 'session', { method: 'POST', headers: { 'X-Rectify': '1' }, body: 'null' })).status, 400);
});

test('contractors connect their own folders and manage only those', async t => {
  const app = await setup(t);
  const { data: { source: ours } } = await app.lta('POST', 'sources', { link: LINK, contract: 'T301' });
  const { data: { source: theirs } } = await app.contractor('POST', 'sources', { link: 'https://drive.google.com/drive/folders/commentfold01', contract: 'T301' });
  assert.equal((await app.contractor('DELETE', `sources/${ours.id}`)).status, 403);
  assert.equal((await app.contractor('DELETE', `sources/${theirs.id}`)).status, 200);
  assert.equal((await app.operator('POST', 'sources', { link: LINK, contract: 'T301' })).status, 403);
});

test('screening blocks unsafe files from download and release', async t => {
  const app = await setup(t);
  const add = async (title, body) => (await app.contractor('POST', `documents?section=b2&contract=T301&title=${title}`, body)).data.document;
  const bad = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR', '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join('');
  for (const [title, body] of [['notes.txt', bad], ['tool.exe', 'hello'], ['fake.pdf', 'MZ program'], ['fake2.pdf', 'hello'], ['macro.xlsm', 'PK xl/vbaProject.bin']]) {
    const document = await add(title, body);
    assert.equal(document.scan.result, 'blocked', title);
    assert.equal((await app.lta('GET', `documents/${document.id}/file`)).status, 409, title);
    assert.equal((await app.lta('POST', `documents/${document.id}/release`, { released: true })).status, 409, title);
  }
  assert.equal((await add('good.pdf', '%PDF-1.7')).scan.result, 'passed');
  assert.equal((await app.contractor('POST', 'documents?section=nowhere&contract=T301&title=a.txt', 'x')).status, 400);
});

test('a file can be viewed from the source without keeping a copy', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  assert.equal((await app.contractor('GET', `sources/${source.id}/view?item=registerxls01`)).data, 'PK register v1');
  assert.equal((await app.operator('GET', `sources/${source.id}/view?item=registerxls01`)).status, 403);
  assert.equal((await app.lta('GET', `sources/${source.id}/view?item=secretfile001`)).status, 404);
  assert.equal(fs.readdirSync(path.join(app.dir, 'files')).length, 0);
  assert.equal((await app.lta('GET', 'documents')).data.documents.length, 0);
});

test('sorted files are linked, moved and saved without duplicates', async t => {
  const app = await setup(t);
  const source = await connectAndOpen(app.lta);
  const link = links => app.contractor('POST', `sources/${source.id}/links`, { links });
  const both = [{ itemId: 'registerxls01', section: 'b8' }, { itemId: 'registerpdf01', section: 'b8' }];
  assert.equal((await link(both)).data.added, 2);
  assert.deepEqual((await link(both)).data, { added: 0, already: 2 });
  assert.equal((await link([{ itemId: 'secretfile001', section: 'b8' }])).status, 404);
  assert.equal((await link([{ itemId: 'registerxls01', section: 'b99' }])).status, 400);
  const list = async who => (await who('GET', 'links')).data.links;
  const [first] = await list(app.lta);
  assert.equal((await list(app.operator)).length, 0);
  assert.equal((await app.operator('GET', `links/${first.id}/view`)).status, 403);
  assert.equal((await app.lta('GET', `links/${first.id}/view`)).data, 'PK register v1');
  assert.equal((await app.lta('POST', `links/${first.id}/move`, { section: 'b10' })).status, 200);
  const saved = await app.lta('POST', `links/${first.id}/save`);
  assert.equal(saved.data.document.section, 'b10');
  assert.equal((await list(app.lta)).length, 1);
  assert.equal((await link(both)).data.added, 0);
  await app.lta('DELETE', `sources/${source.id}`);
  assert.equal((await list(app.lta)).length, 0);
  assert.equal((await app.lta('GET', 'documents')).data.documents.length, 1);
});

test('serves the app and nothing else', async t => {
  const { base } = await setup(t);
  const status = async file => (await fetch(base.replace('/api/', '/') + file)).status;
  for (const file of ['', 'certificate.js', 'defects/index.html', 'defects/js/workflow.js', 'vendor/jszip.min.js']) assert.equal(await status(file), 200, file);
  for (const file of ['server.js', 'lib/store.js', 'data/db.json', 'package.json', 'defects/..%2fserver.js', 'vendor/..%2f..%2fserver.js']) assert.equal(await status(file), 404, file);
});
