const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { FORM, clean } = require('../certificate');
const { setup } = require('./helpers');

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
test('an item goes from LTA to the Contractor, back to LTA, to the Operator, and is accepted', async t => {
  const app = await setup(t);
  const { data: { certificate } } = await app.lta('POST', 'certificates', { contract: 'J101', items: { b4: { attached: 'yes', rows: [{ text: 'Gate' }] } } });
  const move = (role, name, note, item = 'b4') => app[role]('POST', `certificates/${certificate.id}/move`, { item, move: name, note });
  const file = (await app.contractor('POST', 'documents?section=b4&contract=J101&title=gate.txt', 'hello')).data.document;

  assert.equal((await move('contractor', 'send')).status, 403);
  assert.equal((await move('lta', 'send', '', 'b5')).status, 409); // Not ticked, no rows.
  assert.equal((await move('lta', 'skip')).status, 409);           // It has files to submit.
  assert.equal((await move('lta', 'send')).data.item.step, 'submit');
  assert.equal((await move('lta', 'send')).status, 409);           // Already moved on.
  assert.equal((await move('operator', 'submit')).status, 403);
  assert.equal((await move('contractor', 'submit')).data.item.step, 'check');
  assert.equal((await move('lta', 'returnToContractor')).status, 400); // Needs a reason.
  assert.equal((await move('lta', 'returnToContractor', 'Page 3 is missing')).data.item.log.at(-1).note, 'Page 3 is missing');
  await move('contractor', 'submit');
  assert.equal((await app.operator('GET', 'documents')).data.documents.length, 0);
  assert.equal((await move('lta', 'release')).data.item.step, 'review');
  assert.deepEqual((await app.operator('GET', 'documents')).data.documents.map(d => d.id), [file.id]);

  // Saving the form does not touch the workflow, whatever the page sends.
  await app.lta('POST', 'certificates/' + certificate.id, { ...certificate, items: { ...certificate.items, b4: { ...certificate.items.b4, step: 'done', log: [] } } });
  const saved = (await app.lta('GET', 'certificates')).data.certificates[0].items.b4;
  assert.deepEqual([saved.step, saved.log.length], ['review', 5]);
  const { data: { item } } = await move('operator', 'accept');
  assert.deepEqual([item.step, item.log.at(-1).by], ['done', 'T. Lim']);
});
test('an item with nothing to submit goes straight to the Operator', async t => {
  const app = await setup(t);
  const { data: { certificate } } = await app.lta('POST', 'certificates', { contract: 'J101', items: { b2: { attached: 'yes', rows: [{ text: 'NIL' }] }, b9: { attached: 'yes', ends: '2027-06-30' } } });
  for (const item of ['b2', 'b9']) assert.equal((await app.lta('POST', `certificates/${certificate.id}/move`, { item, move: 'skip' })).data.item.step, 'review');
});
