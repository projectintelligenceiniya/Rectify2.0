// Rectify 2.0 server: serves the app and the shared-document API.
// No dependencies beyond Node 22.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const { pipeline } = require('stream/promises');
const path = require('path');
const { createDrive, parseLink, DriveError, FOLDER } = require('./lib/drive');
const { saveCertificate, moveItem, deleteCertificate } = require('./certificate');
const { createScanner } = require('./lib/scan');
const { createStore, TooLargeError } = require('./lib/store');

const MAX_FILE_MB = Number(process.env.MAX_FILE_MB) || 200;

// Demo accounts. Production replaces this table and /api/session with real sign-in;
// every permission check below stays the same.
const USERS = {
  lta: { name: 'Iniya S.', org: 'LTA', role: 'lta', contracts: ['T301'] },
  contractor: { name: 'R. Menon', org: 'Contractor', role: 'contractor', contracts: ['T301'] },
  operator: { name: 'T. Lim', org: 'Operator', role: 'operator', contracts: ['T301'] },
  admin: { name: 'System Admin', org: 'LTA', role: 'admin', contracts: ['T301', 'T302', 'T303'] }
};
const PERMISSIONS = {
  'certificate.edit': ['lta', 'admin'],
  'source.connect': ['lta', 'admin', 'contractor'],
  'source.manage': ['lta', 'admin'],
  'source.browse': ['lta', 'admin', 'contractor'],
  'document.add': ['lta', 'admin', 'contractor'],
  'document.release': ['lta']
};

// Contracts that belong to particular accounts from the start.
const OWNED = new Set(Object.values(USERS).flatMap(u => u.contracts));

// Every file is filed under one TCCC item, B1 to B14.
const SECTIONS = Array.from({ length: 14 }, (_, i) => 'b' + (i + 1));

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

function createApp({ drive, store, scan = createScanner() }) {
  const { db, save } = store;
  const sessions = new Map();
  // Folder and file ids seen while listing each source. Only these can be opened,
  // so a connected folder cannot be used to reach anything outside it.
  const listed = new Map();

  // Demo rule: every demo account can open a contract created in the app. In production,
  // an administrator grants access to each new contract.
  function account(role) {
    const created = db.certificates.map(c => c.contract).filter(c => c && !OWNED.has(c));
    return { ...USERS[role], contracts: [...USERS[role].contracts, ...created] };
  }
  const inUse = contract => ['sources', 'links', 'documents'].some(k => db[k].some(r => r.contract === contract));
  const mayOpen = (user, c) => (c.contract ? user.contracts.includes(c.contract) : PERMISSIONS['certificate.edit'].includes(user.role));
  async function storeCertificate(req, id) {
    const user = currentUser(req);
    requirePermission(user, 'certificate.edit');
    const existing = id && db.certificates.find(c => c.id === id);
    if (existing && !mayOpen(user, existing)) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    const certificate = saveCertificate(db.certificates, id, await readJson(req, 500000), {
      newId: () => crypto.randomUUID(), user: user.name, inUse,
      mayUse: contract => user.contracts.includes(contract) || (!OWNED.has(contract) && !inUse(contract))
    });
    save();
    return { certificate };
  }

  function currentUser(req) {
    const sid = (req.headers.cookie || '').match(/(?:^|;\s*)rectify_sid=([\w-]+)/);
    const role = sid && sessions.get(sid[1]);
    if (!role) throw new HttpError(401, 'SIGNED_OUT', 'Your session has ended. Reload the page.');
    return account(role);
  }
  function requirePermission(user, action) {
    if (!PERMISSIONS[action].includes(user.role)) throw new HttpError(403, 'FORBIDDEN', 'Your role is not allowed to do this.');
  }
  function requireContract(user, contract) {
    if (!user.contracts.includes(contract)) throw new HttpError(403, 'OUT_OF_SCOPE', 'Your account is not scoped to this contract.');
  }
  function find(collection, id, user) {
    const record = db[collection].find(r => r.id === id && user.contracts.includes(r.contract));
    if (!record) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    return record;
  }
  const canManage = (user, s) => PERMISSIONS['source.manage'].includes(user.role) || s.connectedByRole === user.role;
  const canSee = (user, d) => user.contracts.includes(d.contract) && (user.role !== 'operator' || d.released);
  const publicDocument = ({ fileId, ...d }) => d;

  function listedItems(source) {
    if (!listed.has(source.id)) {
      listed.set(source.id, new Map([[source.driveId, { id: source.driveId, name: source.name, mimeType: source.mimeType, path: '' }]]));
    }
    return listed.get(source.id);
  }
  async function listSourceFolder(source, folderId) {
    const known = listedItems(source);
    const folder = known.get(folderId);
    if (!folder) throw new HttpError(404, 'NOT_IN_SOURCE', 'That folder is not part of this source. Open it from the top.');
    if (folder.mimeType !== FOLDER) return [folder];
    const { items } = await drive.listFolder(folderId);
    const parent = folderId === source.driveId ? '' : `${folder.path}${folder.name}/`;
    for (const item of items) known.set(item.id, { ...item, path: parent });
    return items;
  }

  function requireSection(section) {
    if (!SECTIONS.includes(section)) throw new HttpError(400, 'BAD_SECTION', 'Choose which TCCC item the file belongs to.');
    return section;
  }
  function requirePassed(document) {
    if (document.scan.result !== 'passed') throw new HttpError(409, 'BLOCKED', `Blocked by screening. ${document.scan.reason}`);
  }

  // Fetches, screens and shows a Drive file, then discards the temporary copy.
  async function showFromDrive(item, res) {
    const file = await drive.download(item);
    const stored = await store.writeFile(file.body);
    try {
      const verdict = await scan(file.name, store.pathOf(stored.id));
      if (verdict.result !== 'passed') throw new HttpError(409, 'BLOCKED', `Blocked by screening. ${verdict.reason}`);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': stored.size, 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store' });
      await pipeline(store.readFile(stored.id), res);
    } finally { store.removeFile(stored.id); }
  }
  async function saveFromDrive(item, details, user) {
    const file = await drive.download(item);
    const saved = await addDocument(await store.writeFile(file.body), {
      ...details, title: file.name, mimeType: file.mimeType, origin: 'Google Drive', driveId: item.id
    }, user);
    db.links = db.links.filter(l => l.driveId !== item.id || l.contract !== details.contract);
    save();
    return saved;
  }

  async function addDocument(stored, details, user) {
    const history = details.driveId
      ? db.documents.filter(d => d.driveId === details.driveId && d.contract === details.contract)
      : [];
    const latest = history.at(-1);
    if (latest && latest.sha256 === stored.sha256) {
      store.removeFile(stored.id);
      return { status: 'unchanged', document: publicDocument(latest) };
    }
    const verdict = await scan(details.title, store.pathOf(stored.id)).catch(e => {
      store.removeFile(stored.id);
      console.error(e);
      throw new HttpError(503, 'SCAN_FAILED', 'The file could not be screened, so it was not saved. Try again.');
    });
    const document = {
      id: crypto.randomUUID(), fileId: stored.id, size: stored.size, sha256: stored.sha256,
      ...details, revision: history.length + 1, released: false, scan: verdict,
      addedBy: user.name, addedByOrg: user.org, addedAt: new Date().toISOString()
    };
    db.documents.push(document);
    save();
    return { status: history.length ? 'revised' : 'added', document: publicDocument(document) };
  }

  async function move(collection, req, id) {
    const user = currentUser(req);
    requirePermission(user, 'document.add');
    const record = find(collection, id, user);
    record.section = requireSection((await readJson(req)).section);
    save();
    return { ok: true };
  }

  const routes = {
    'GET /api/session': req => ({ user: currentUser(req), drive: { mode: drive.mode, accountEmail: drive.accountEmail } }),

    'POST /api/session': async (req, res) => {
      const { role } = await readJson(req);
      if (!Object.hasOwn(USERS, role)) throw new HttpError(400, 'BAD_ROLE', 'Unknown demo role.');
      const sid = crypto.randomUUID();
      sessions.set(sid, role);
      res.setHeader('Set-Cookie', `rectify_sid=${sid}; Path=/; HttpOnly; SameSite=Strict`);
      return { user: account(role), drive: { mode: drive.mode, accountEmail: drive.accountEmail } };
    },

    'GET /api/certificates': req => {
      const user = currentUser(req);
      return { certificates: db.certificates.filter(c => mayOpen(user, c)) };
    },
    'POST /api/certificates': req => storeCertificate(req, null),
    'POST /api/certificates/:id': (req, _res, id) => storeCertificate(req, id),
    'POST /api/certificates/:id/move': async (req, _res, id) => {
      const user = currentUser(req);
      const certificate = db.certificates.find(c => c.id === id && mayOpen(user, c));
      if (!certificate) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
      const { item: section, move, note } = await readJson(req);
      const item = moveItem(certificate, requireSection(section), move, { role: user.role, user: user.name, note });
      // Releasing an item lets the Operator see every file in it that passed screening.
      if (item.step === 'review') {
        for (const d of db.documents) if (d.contract === certificate.contract && d.section === section && d.scan.result === 'passed') d.released = true;
      }
      save();
      return { item };
    },
    'DELETE /api/certificates/:id': (req, _res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'certificate.edit');
      if (!db.certificates.some(c => c.id === id && mayOpen(user, c))) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
      deleteCertificate(db.certificates, id, inUse);
      save();
      return { ok: true };
    },

    'GET /api/sources': req => {
      const user = currentUser(req);
      requirePermission(user, 'source.browse');
      return { sources: db.sources.filter(s => user.contracts.includes(s.contract)).map(s => ({ ...s, manageable: canManage(user, s) })) };
    },

    'POST /api/sources': async req => {
      const user = currentUser(req);
      requirePermission(user, 'source.connect');
      const { link, contract, section = '' } = await readJson(req);
      requireContract(user, contract);
      if (section) requireSection(section);
      const target = parseLink(link);
      if (db.sources.some(s => s.driveId === target.id && s.contract === contract && (s.section || '') === section)) {
        throw new HttpError(409, 'ALREADY_CONNECTED', 'This is already connected here.');
      }
      const found = target.kind === 'folder'
        ? { name: (await drive.listFolder(target.id)).name, mimeType: FOLDER }
        : await drive.getFile(target.id, target.mimeType);
      const source = {
        id: crypto.randomUUID(), contract, section, driveId: target.id, name: found.name, mimeType: found.mimeType,
        connectedBy: user.name, connectedByRole: user.role, connectedAt: new Date().toISOString()
      };
      db.sources.push(source);
      save();
      return { source };
    },

    'DELETE /api/sources/:id': (req, _res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'source.connect');
      const source = find('sources', id, user);
      if (!canManage(user, source)) throw new HttpError(403, 'FORBIDDEN', 'Only LTA or the party that connected this folder can disconnect it.');
      db.sources.splice(db.sources.indexOf(source), 1);
      db.links = db.links.filter(l => l.sourceId !== id);
      listed.delete(id);
      save();
      return { ok: true };
    },

    'GET /api/sources/:id/items': async (req, _res, id, query) => {
      const user = currentUser(req);
      requirePermission(user, 'source.browse');
      const source = find('sources', id, user);
      const items = await listSourceFolder(source, query.get('folder') || source.driveId);
      const filed = new Map([...db.links, ...db.documents].filter(r => r.contract === source.contract && r.driveId).map(r => [r.driveId, r.section]));
      return { items: items.map(i => ({ ...i, folder: i.mimeType === FOLDER, filed: filed.get(i.id) || null })) };
    },

    // Shows a file straight from the source without keeping a copy.
    'GET /api/sources/:id/view': async (req, res, id, query) => {
      const user = currentUser(req);
      requirePermission(user, 'source.browse');
      const item = listedItems(find('sources', id, user)).get(query.get('item'));
      if (!item || item.mimeType === FOLDER) throw new HttpError(404, 'NOT_IN_SOURCE', 'That file is not part of this source.');
      await showFromDrive(item, res);
    },

    'POST /api/sources/:id/import': async (req, _res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'document.add');
      const source = find('sources', id, user);
      const { itemId, section } = await readJson(req);
      requireSection(section);
      const item = listedItems(source).get(itemId);
      if (!item || item.mimeType === FOLDER) throw new HttpError(404, 'NOT_IN_SOURCE', 'That file is not part of this source.');
      return saveFromDrive(item, { contract: source.contract, section, location: `${source.name}/${item.path}` }, user);
    },

    // A link files a Drive document under a TCCC item without copying it.
    'POST /api/sources/:id/links': async (req, _res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'document.add');
      const source = find('sources', id, user);
      const { links } = await readJson(req, 500000);
      if (!Array.isArray(links)) throw new HttpError(400, 'BAD_REQUEST', 'Request refused.');
      const known = listedItems(source);
      const sameContract = r => r.contract === source.contract;
      const linked = new Map(db.links.filter(sameContract).map(l => [l.driveId, l]));
      const stored = new Set(db.documents.filter(sameContract).map(d => d.driveId));
      for (const { itemId, section } of links) {
        requireSection(section);
        if (!known.has(itemId) || known.get(itemId).mimeType === FOLDER) throw new HttpError(404, 'NOT_IN_SOURCE', 'One of the files is not part of this source.');
      }
      let added = 0;
      for (const { itemId, section } of links) {
        const item = known.get(itemId);
        if (stored.has(itemId)) continue;
        const existing = linked.get(itemId);
        if (existing) { existing.section = section; continue; }
        const link = {
          id: crypto.randomUUID(), sourceId: id, contract: source.contract, section, driveId: itemId, title: item.name, mimeType: item.mimeType,
          size: item.size, location: `${source.name}/${item.path}`, addedBy: user.name
        };
        db.links.push(link);
        linked.set(itemId, link);
        added++;
      }
      save();
      return { added, already: links.length - added };
    },

    'GET /api/links': req => {
      const user = currentUser(req);
      return { links: PERMISSIONS['source.browse'].includes(user.role) ? db.links.filter(l => user.contracts.includes(l.contract)) : [] };
    },

    'GET /api/links/:id/view': async (req, res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'source.browse');
      const link = find('links', id, user);
      await showFromDrive({ id: link.driveId, name: link.title, mimeType: link.mimeType }, res);
    },

    'POST /api/links/:id/save': (req, _res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'document.add');
      const { driveId, title, mimeType, contract, section, location } = find('links', id, user);
      return saveFromDrive({ id: driveId, name: title, mimeType }, { contract, section, location }, user);
    },

    'POST /api/links/:id/move': (req, _res, id) => move('links', req, id),
    'POST /api/documents/:id/move': (req, _res, id) => move('documents', req, id),

    'GET /api/documents': req => {
      const user = currentUser(req);
      return { documents: db.documents.filter(d => canSee(user, d)).map(publicDocument).reverse() };
    },

    'POST /api/documents': async (req, _res, _id, query) => {
      const user = currentUser(req);
      requirePermission(user, 'document.add');
      requireContract(user, query.get('contract'));
      requireSection(query.get('section'));
      const title = cleanText(query.get('title'));
      if (!title) throw new HttpError(400, 'BAD_TITLE', 'The file needs a name.');
      return addDocument(await store.writeFile(req), {
        contract: query.get('contract'), section: query.get('section'), title,
        mimeType: 'application/octet-stream', origin: 'Upload', location: '', driveId: null
      }, user);
    },

    'POST /api/documents/:id/release': async (req, _res, id) => {
      const user = currentUser(req);
      requirePermission(user, 'document.release');
      const document = find('documents', id, user);
      requirePassed(document);
      document.released = (await readJson(req)).released === true;
      save();
      return { document: publicDocument(document) };
    },

    'GET /api/documents/:id/file': (req, res, id) => {
      const user = currentUser(req);
      const document = find('documents', id, user);
      if (!canSee(user, document)) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
      requirePassed(document);
      res.writeHead(200, {
        'Content-Type': document.mimeType, 'Content-Length': document.size,
        // Always a download: a shared file must never run as a page on this site.
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(document.title).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`
      });
      store.readFile(document.fileId).on('error', () => res.destroy()).pipe(res);
    }
  };

  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') return sendJson(res, 200, { ok: true });
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
    try {
      // Browsers only add this header to same-site script requests, which blocks forged posts.
      if (req.method !== 'GET' && req.headers['x-rectify'] !== '1') throw new HttpError(403, 'BAD_REQUEST', 'Request refused.');
      const [, , resource, id, action] = url.pathname.split('/');
      const key = `${req.method} /api/${resource}${id ? '/:id' : ''}${action ? '/' + action : ''}`;
      const route = Object.hasOwn(routes, key) && routes[key];
      if (!route) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
      const body = await route(req, res, id, url.searchParams);
      if (body) sendJson(res, 200, body);
    } catch (e) {
      if (res.headersSent) return res.destroy();
      if (e instanceof TooLargeError) return sendJson(res, 413, { code: 'TOO_LARGE', error: `Files must be ${MAX_FILE_MB} MB or smaller.` });
      if (e instanceof HttpError || e instanceof DriveError || e.status) return sendJson(res, e.status, { code: e.code, error: e.message });
      console.error(e);
      sendJson(res, 500, { code: 'SERVER_ERROR', error: 'Something went wrong in Rectify. Try again.' });
    }
  };
}

const cleanText = s => String(s || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200);

async function readJson(req, limit = 20000) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > limit) throw new HttpError(413, 'TOO_LARGE', 'Request too large.');
  }
  try { return JSON.parse(text) || {}; } catch { throw new HttpError(400, 'BAD_JSON', 'Request refused.'); }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

// Only these files and folders are public.
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const PUBLIC = /^\/(index\.html|sorter\.js|certificate\.js|sample\.js|config\.js|browser-host\.js|vendor\/[\w.-]+|defects\/([\w-]+\.(html|js|css)|js\/[\w-]+\.js))$/;
function serveStatic(pathname, res) {
  const file = pathname === '/' ? '/index.html' : pathname;
  const type = TYPES[path.extname(file)];
  if (!PUBLIC.test(file) || !type) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(path.join(__dirname, file), (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
    res.end(data);
  });
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const drive = createDrive();
  const store = createStore(process.env.DATA_DIR || path.join(__dirname, 'data'), MAX_FILE_MB * 1024 * 1024);
  const server = http.createServer(createApp({ drive, store }));
  server.listen(port, host, () => console.log(`Rectify 2.0 running on http://${host}:${port} (Google Drive: ${drive.mode} mode)`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}

module.exports = { createApp };
