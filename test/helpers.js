// Starts a Rectify server with empty storage and signs in as all four demo accounts.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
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

module.exports = { setup };
