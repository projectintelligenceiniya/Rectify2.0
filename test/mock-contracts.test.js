const test = require('node:test');
const assert = require('node:assert/strict');
const { FORM, MOVES, stepOf } = require('../certificate');
const contracts = require('./mock-contracts');
const { setup } = require('./helpers');

const PDF = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF';

for (const mock of contracts) {
  test(`mock contract ${mock.certificate.contract}: ${mock.about}`, async t => {
    const app = await setup(t);
    const ok = ({ status, data }) => { assert.equal(status, 200, JSON.stringify(data)); return data; };
    const { certificate } = ok(await app.lta('POST', 'certificates', mock.certificate));
    for (const [section, names] of Object.entries(mock.files)) {
      for (const title of names) {
        const { document } = ok(await app.contractor('POST', 'documents?' + new URLSearchParams({ contract: certificate.contract, section, title }), PDF));
        assert.equal(document.scan.result, mock.blocked?.includes(title) ? 'blocked' : 'passed', title);
      }
    }
    for (const [item, moves] of Object.entries(mock.moves)) {
      for (const [move, note] of moves.map(m => [m].flat())) {
        // Every other role is refused before the right one makes the move.
        for (const role of ['lta', 'contractor', 'operator'].filter(r => r !== MOVES[move].by)) {
          assert.equal((await app[role]('POST', `certificates/${certificate.id}/move`, { item, move, note })).status, 403, `${role} ${move}`);
        }
        ok(await app[MOVES[move].by]('POST', `certificates/${certificate.id}/move`, { item, move, note }));
      }
    }
    for (const role of ['lta', 'contractor', 'operator']) {
      const [seen] = ok(await app[role]('GET', 'certificates')).certificates;
      assert.deepEqual(Object.fromEntries(FORM.items.map(({ id }) => [id, seen.items[id].attached === 'no' ? 'na' : stepOf(seen.items[id])])), mock.expect.steps);
      for (const field of ['contract', 'seq', 'title', 'contractor']) assert.equal(seen[field], mock.certificate[field]);
      for (const [id, reason] of Object.entries(mock.expect.reason || {})) assert.equal(seen.items[id].log.at(-1).note, reason);
    }
    assert.equal(ok(await app.operator('GET', 'documents')).documents.length, mock.expect.operator);
  });
}
