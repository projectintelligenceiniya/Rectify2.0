const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createDrive, parseLink, FOLDER } = require('../lib/drive');
const { createFakeGoogle, reply } = require('./fake-google');

const read = async body => new Response(body).text();

test('accepts the kinds of link people paste', () => {
  assert.deepEqual(parseLink(' https://drive.google.com/drive/folders/rootfolder01?usp=sharing '), { id: 'rootfolder01', kind: 'folder', mimeType: '' });
  assert.equal(parseLink('https://drive.google.com/drive/u/0/folders/rootfolder01').id, 'rootfolder01');
  assert.equal(parseLink('https://drive.google.com/open?id=rootfolder01').id, 'rootfolder01');
  assert.equal(parseLink('https://drive.google.com/file/d/registerpdf01/view').kind, 'file');
  assert.match(parseLink('https://docs.google.com/spreadsheets/d/registerxls01/edit').mimeType, /spreadsheet/);
});

test('refuses anything that is not a Google Drive link', () => {
  for (const bad of ['', 'hello', 'http://drive.google.com/drive/folders/rootfolder01', 'https://drive.google.com.evil.sg/drive/folders/rootfolder01',
    'https://169.254.169.254/drive/folders/rootfolder01', 'https://drive.google.com/drive/my-drive', "https://drive.google.com/open?id=a'%20or%20b12345"]) {
    assert.throws(() => parseLink(bad), { code: 'BAD_LINK' }, bad);
  }
});

test('link mode lists folders, files and Google documents', async () => {
  const { items, name } = await createDrive({}, createFakeGoogle().fetchImpl).listFolder('commentfold01');
  assert.equal(name, '1.HOTO comment sheets');
  assert.equal(items.length, 5);
  assert.equal(items[1].name, 'Depot HOTO "final".pdf');
  assert.equal(items[2].mimeType, 'application/vnd.google-apps.document');
  const root = await createDrive({}, createFakeGoogle().fetchImpl).listFolder('rootfolder01');
  assert.equal(root.items[1].name, '2.O&M manual & Training');
  assert.ok(root.items.every(i => i.mimeType === FOLDER));
});

test('explains private, missing and refused items', async () => {
  const drive = createDrive({}, createFakeGoogle().fetchImpl);
  await assert.rejects(drive.listFolder('privatefold01'), { code: 'NOT_SHARED' });
  await assert.rejects(drive.listFolder('doesnotexist1'), { code: 'NOT_SHARED' });
  await assert.rejects(drive.getFile('privatefile01'), { code: 'NOT_SHARED' });
  await assert.rejects(drive.download({ id: 'blockedfile01', name: 'No downloads.pdf', mimeType: 'application/pdf' }), { code: 'DOWNLOAD_REFUSED' });
  await assert.rejects(createDrive({}, async () => { throw new TypeError('blocked'); }).listFolder('rootfolder01'), { code: 'UNREACHABLE' });
  await assert.rejects(createDrive({}, async () => reply('', { status: 429 })).listFolder('rootfolder01'), { code: 'RATE_LIMITED' });
  await assert.rejects(createDrive({}, async () => reply('<title>New design</title>')).listFolder('rootfolder01'), { code: 'UNEXPECTED_PAGE' });
});

test('exports Google documents to Office files', async () => {
  const drive = createDrive({}, createFakeGoogle().fetchImpl);
  const file = await drive.download({ id: 'nativedoc0001', name: 'Meeting notes', mimeType: 'application/vnd.google-apps.document' });
  assert.equal(file.name, 'Meeting notes.docx');
  assert.equal(await read(file.body), 'PK exported');
});

test('service-account mode signs in, follows pages and resolves shortcuts', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  let tokens = 0;
  const drive = createDrive({
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'rectify@demo.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
  }, async (input, options) => {
    const json = o => reply(JSON.stringify(o), { type: 'application/json', url: String(input) });
    if (String(input).startsWith('https://oauth2.googleapis.com')) {
      tokens++;
      const [head, claims, signature] = options.body.get('assertion').split('.');
      assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, 'base64url')));
      assert.match(JSON.parse(Buffer.from(claims, 'base64url')).scope, /drive\.readonly$/);
      return json({ access_token: 'tok', expires_in: 3600 });
    }
    assert.equal(options.headers.Authorization, 'Bearer tok');
    const url = new URL(input);
    if (url.pathname.endsWith('/rootfolder01')) return json({ name: 'Depot' });
    return url.searchParams.get('pageToken')
      ? json({ files: [{ id: 'shortcut00001', name: 'Link', mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId: 'targetfile001', targetMimeType: 'application/pdf' } }] })
      : json({ nextPageToken: 'p2', files: [{ id: 'firstfile0001', name: 'A.pdf', mimeType: 'application/pdf', size: '12', modifiedTime: '2026-03-16T00:00:00Z' }] });
  });
  const { items } = await drive.listFolder('rootfolder01');
  assert.deepEqual(items.map(i => i.id), ['firstfile0001', 'targetfile001']);
  assert.equal(tokens, 1);
  assert.equal(drive.accountEmail, 'rectify@demo.iam.gserviceaccount.com');
});
