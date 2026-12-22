const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { FORM, clean } = require('../certificate');
const { createApp } = require('../server');
const { createDrive } = require('../lib/drive');
const { createStore } = require('../lib/store');

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rectify-'));
  const server = http.createServer(createApp({ drive: createDrive({}, () => { throw new Error('no Drive here'); }), store: createStore(dir, 2000) }));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const app = { dir };
  for (const role of ['lta', 'contractor', 'operator', 'admin']) {
    const signIn = await fetch(base + 'session', { method: 'POST', headers: { 'X-Rectify': '1' }, body: JSON.stringify({ role }) });
    const cookie = signIn.headers.get('set-cookie').split(';')[0];
    app[role] = async (method, url, body) => {
      const res = await fetch(base + url, { method, headers: { cookie, 'X-Rectify': '1' }, body: typeof body === 'object' ? JSON.stringify(body) : body });
      return { status: res.status, data: await res.json() };
    };
  }
  return app;
}
const list = async call => (await call('GET', 'certificates')).data.certificates.map(c => c.contract);

test('a new certificate is blank', () => {
  const c = clean();
  assert.deepEqual([c.contract, c.seq, c.title, c.contractor, c.scope], ['', '', '', '', '']);
  assert.equal(FORM.items.length, 14);
  assert.ok(Object.values(c.items).every(i => i.attached === '' && !i.rows.length));
  assert.ok(c.signatures.length === 5 && c.signatures.every(s => !s.name && !s.designation && !s.date));
});
test('only the fields of the form are kept', () => {
  const c = clean({ contract: ' j101 ', extra: 1, items: { b2: { attached: 'maybe', rows: [{ text: ' NIL\n', x: 1 }, { text: '' }] }, b9: { ends: 'soon' }, b99: {} } });
  assert.equal(c.contract, 'J101');
  assert.ok(!('extra' in c) && !('b99' in c.items));
  assert.deepEqual(c.items.b2, { attached: '', rows: [{ text: 'NIL', remark: '' }] });
  assert.equal(c.items.b9.ends, '');
});
test('LTA creates and fills in a certificate, the others can only read it', async t => {
  const app = await setup(t);
  const { data: { certificate } } = await app.lta('POST', 'certificates', { title: 'New depot' });
  assert.deepEqual([await list(app.lta), await list(app.contractor), await list(app.operator)], [[''], [], []]);
  assert.equal((await app.lta('POST', 'certificates/' + certificate.id, { ...certificate, contract: 'J101' })).status, 200);
  assert.deepEqual([await list(app.contractor), await list(app.operator)], [['J101'], ['J101']]);
  for (const role of ['contractor', 'operator']) {
    assert.equal((await app[role]('POST', 'certificates', { contract: 'J102' })).status, 403);
    assert.equal((await app[role]('POST', 'certificates/' + certificate.id, { contract: 'J101' })).status, 403);
    assert.equal((await app[role]('DELETE', 'certificates/' + certificate.id)).status, 403);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(app.dir, 'db.json'), 'utf8')).certificates[0].title, 'New depot');
});
test('one certificate per contract, within the account\'s contracts', async t => {
  const app = await setup(t);
  assert.equal((await app.lta('POST', 'certificates', { contract: 'T301' })).status, 200);
  assert.equal((await app.lta('POST', 'certificates', { contract: 't301' })).status, 409);
  assert.equal((await app.lta('POST', 'certificates', { contract: 'T302' })).status, 403); // Belongs to another account.
  assert.equal((await app.lta('POST', 'certificates', { contract: '<b>' })).status, 400);
  const { data: { certificate } } = await app.admin('POST', 'certificates', { contract: 'T302' });
  assert.deepEqual(await list(app.lta), ['T301']);
  assert.equal((await app.lta('POST', 'certificates/' + certificate.id, { title: 'x' })).status, 404);
  assert.equal((await app.lta('DELETE', 'certificates/' + certificate.id)).status, 404);
});
test('a contract with files keeps its number and its certificate', async t => {
  const app = await setup(t);
  const { data: { certificate } } = await app.lta('POST', 'certificates', { contract: 'J101' });
  assert.equal((await app.contractor('POST', 'documents?section=b3&contract=J101&title=a.txt', 'hello')).status, 200);
  assert.equal((await app.lta('POST', 'certificates/' + certificate.id, { contract: 'J102' })).status, 409);
  assert.equal((await app.lta('DELETE', 'certificates/' + certificate.id)).status, 409);
  const { data: { certificate: other } } = await app.lta('POST', 'certificates', { contract: 'J103' });
  assert.equal((await app.lta('DELETE', 'certificates/' + other.id)).status, 200);
  assert.deepEqual(await list(app.lta), ['J101']);
});
