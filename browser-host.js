// Stands in for the Rectify server when the app runs as a plain web page, for example on
// GitHub Pages or inside Claude. It answers the same api/ requests with the same role and contract
// rules as server.js, and keeps certificates and files in this browser only.
// Google Drive: inside Claude it reads folders through the viewer's own connection. Elsewhere a page
// cannot read Drive, so a connected folder is shown in Google's own folder view.
async function startBrowserHost() {
  const DRIVE = 'Google Drive';
  const FOLDER = 'application/vnd.google-apps.folder';
  const MAX_BYTES = 10 * 1024 * 1024; // Limit of the connector's download tool.
  const OFFICE = 'application/vnd.openxmlformats-officedocument.';
  const EXPORTS = {
    'application/vnd.google-apps.document': { ext: 'docx', mime: OFFICE + 'wordprocessingml.document' },
    'application/vnd.google-apps.spreadsheet': { ext: 'xlsx', mime: OFFICE + 'spreadsheetml.sheet' },
    'application/vnd.google-apps.presentation': { ext: 'pptx', mime: OFFICE + 'presentationml.presentation' }
  };
  const USERS = {
    lta: { name: 'Iniya S.', org: 'LTA', role: 'lta', contracts: ['T301'] },
    contractor: { name: 'R. Menon', org: 'Contractor', role: 'contractor', contracts: ['T301'] },
    operator: { name: 'T. Lim', org: 'Operator', role: 'operator', contracts: ['T301'] },
    admin: { name: 'System Admin', org: 'LTA', role: 'admin', contracts: ['T301', 'T302', 'T303'] }
  };
  const MAY = {
    certificate: ['lta', 'admin'], connect: ['lta', 'admin', 'contractor'], manage: ['lta', 'admin'], browse: ['lta', 'admin', 'contractor'],
    add: ['lta', 'admin', 'contractor'], release: ['lta']
  };
  const OWNED = new Set(Object.values(USERS).flatMap(u => u.contracts));
  const CERTIFICATES_KEY = 'rectify-certificates';
  let certificates = [];
  try { certificates = JSON.parse(localStorage.getItem(CERTIFICATES_KEY)) || []; } catch { /* no browser storage: kept until reload */ }
  // Every demo account can open a contract created in the app, as in server.js.
  const account = role => ({ ...USERS[role], contracts: [...USERS[role].contracts, ...certificates.map(c => c.contract).filter(c => c && !OWNED.has(c))] });
  let user = account('lta'), sources = [], links = [], documents = [];
  const listed = new Map(), inClaude = !!window.claude;

  // ---- Files are kept in IndexedDB. Without it they last until the page is reloaded. ----
  const files = new Map();
  const database = await new Promise(done => {
    try {
      const open = indexedDB.open('rectify-files', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kept');
      open.onsuccess = () => done(open.result);
      open.onerror = open.onblocked = () => done(null);
    } catch { done(null); }
  });
  const inDatabase = (mode, act) => new Promise((done, failed) => {
    const request = act(database.transaction('kept', mode).objectStore('kept'));
    request.onsuccess = () => done(request.result);
    request.onerror = () => failed(request.error);
  });
  async function keepInBrowser(key, value) {
    try { if (database) await inDatabase('readwrite', store => store.put(value, key)); }
    catch (e) { console.warn('This browser has no room to keep the file', e); }
  }
  const keepRecords = () => keepInBrowser('records', { sources, links, documents });
  const fileOf = async id => files.get(id) || (await inDatabase('readonly', store => store.get(id)));
  if (database) ({ sources, links, documents } = (await inDatabase('readonly', store => store.get('records'))) || { sources, links, documents });
  function itemsSeen(source) {
    if (!listed.has(source.id)) listed.set(source.id, new Map([[source.driveId, { id: source.driveId, name: source.name, mimeType: source.mimeType, path: '' }]]));
    return listed.get(source.id);
  }

  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const allow = action => MAY[action].includes(user.role) || fail(403, 'Your role is not allowed to do this.');
  const inScope = contract => user.contracts.includes(contract) || fail(403, 'Your account is not scoped to this contract.');
  const canSee = d => user.contracts.includes(d.contract) && (user.role !== 'operator' || d.released);
  const find = (list, id) => list.find(r => r.id === id && user.contracts.includes(r.contract)) || fail(404, 'Not found.');

  // ---- Google Drive, through the viewer's connector ----
  const DRIVE_ERRORS = {
    server_not_connected: 'Google Drive is not connected to your Claude account. Add it in Claude under Settings, Connectors, then try again.',
    needs_reauth: 'Your Google Drive connection has expired. Reconnect it in Claude under Settings, Connectors.',
    not_in_manifest: 'This page was not allowed to use Google Drive. Reload it and choose Allow when asked.',
    blocked_by_policy: 'Your organisation does not allow this page to use Google Drive.',
    server_unavailable: 'Google Drive did not answer. Try again in a moment.'
  };
  async function callDrive(tool, input) {
    const mcp = await window.claude?.use('mcp');
    if (!mcp) fail(503, 'This view cannot reach your Google Drive connection. Open the page in Claude while signed in.');
    try { return await mcp.callTool(DRIVE, tool, input, { cache: false }); }
    catch (e) { fail(502, DRIVE_ERRORS[e.code] || `Google Drive refused the request: ${e.message}`); }
  }
  function dataOf(result) {
    if (result.payload && typeof result.payload === 'object') return result.payload;
    for (const block of result.content || []) {
      try { return JSON.parse(block.text); } catch { /* not the JSON block */ }
    }
    return {};
  }
  const itemOf = f => ({
    id: f.id, name: (f.title || '').trim(), mimeType: f.mimeType || '',
    modified: (f.modifiedTime || '').slice(0, 10), size: f.fileSize ? Number(f.fileSize) : null
  });
  async function listFolder(id) {
    const items = new Map();
    let pageToken;
    do {
      const page = dataOf(await callDrive('search_files', {
        query: `parentId = '${id}'`, excludeContentSnippets: true, pageSize: 100, ...(pageToken && { pageToken })
      }));
      for (const f of page.files || []) items.set(f.id, itemOf(f));
      pageToken = page.nextPageToken === pageToken ? null : page.nextPageToken;
    } while (pageToken);
    return [...items.values()];
  }
  async function download(item) {
    if (item.size > MAX_BYTES) fail(413, 'Over 10 MB, the limit when running inside Claude. The Rectify server version can import it.');
    const native = EXPORTS[item.mimeType];
    if (!native && item.mimeType.startsWith('application/vnd.google-apps.')) fail(415, 'This type of Google file cannot be imported.');
    const result = await callDrive('download_file_content', { fileId: item.id, ...(native && { exportMimeType: native.mime }) });
    const data = dataOf(result);
    const base64 = (result.content || []).map(b => b.resource?.blob || b.data).find(Boolean) || data.content || data.data || data.blob;
    if (typeof base64 !== 'string') fail(502, 'Google Drive answered without the file contents, so it could not be imported here.');
    const mimeType = native ? native.mime : item.mimeType;
    const bytes = Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const suffix = native && !item.name.toLowerCase().endsWith('.' + native.ext) ? '.' + native.ext : '';
    return { name: item.name + suffix, blob: new Blob([bytes], { type: mimeType }) };
  }

  // The same stand-in check as lib/scan.js. It is not a malware scanner.
  const TEST_SIGNATURE = ['EICAR', 'STANDARD', 'ANTIVIRUS', 'TEST', 'FILE'].join('-');
  async function check(name, blob) {
    const text = async part => new TextDecoder('latin1').decode(await part.arrayBuffer());
    const EDGE = 1024 * 1024, head = await text(blob.slice(0, EDGE)), tail = await text(blob.slice(-EDGE));
    const reason =
      /\.(exe|dll|msi|bat|cmd|com|scr|ps1|vbs|js|jar|apk|dmg|pkg|sh|hta|lnk)$/i.test(name) || head.startsWith('MZ') || head.startsWith('\x7fELF') ? 'Programs and scripts are not accepted.'
      : /\.pdf$/i.test(name) && !head.startsWith('%PDF') ? 'The contents do not match a PDF file.'
      : /\.(xlsx|xlsm|docx|docm|pptx|pptm|zip)$/i.test(name) && !head.startsWith('PK') ? 'The contents do not match the file type.'
      : head.includes(TEST_SIGNATURE) || tail.includes(TEST_SIGNATURE) ? 'Matches the standard antivirus test file.'
      : tail.includes('vbaProject.bin') ? 'Contains macros.' : '';
    return { result: reason ? 'blocked' : 'passed', reason, by: 'Demo check' };
  }
  const passed = scan => scan.result === 'passed' || fail(409, `Blocked by screening. ${scan.reason}`);
  const manages = s => MAY.manage.includes(user.role) || s.connectedByRole === user.role;

  // ---- The api/ routes ----
  async function addDocument(blob, details) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    const sha256 = [...hash].map(b => b.toString(16).padStart(2, '0')).join('');
    const history = details.driveId ? documents.filter(d => d.driveId === details.driveId && d.contract === details.contract) : [];
    if (history.at(-1)?.sha256 === sha256) return { status: 'unchanged', document: history.at(-1) };
    const document = { id: crypto.randomUUID(), size: blob.size, sha256, ...details, revision: history.length + 1, released: false, scan: await check(details.title, blob), addedBy: user.name };
    documents.push(document);
    files.set(document.id, blob);
    await keepInBrowser(document.id, blob);
    return { status: history.length ? 'revised' : 'added', document };
  }
  const linkItem = l => ({ id: l.driveId, name: l.title, mimeType: l.mimeType, size: l.size });
  async function show(item) {
    const { name, blob } = await download(item);
    passed(await check(name, blob));
    return blob;
  }
  async function keep(item, details) {
    const { name, blob } = await download(item);
    const saved = await addDocument(blob, { ...details, title: name, origin: 'Google Drive', driveId: item.id });
    links = links.filter(l => l.driveId !== item.id || l.contract !== details.contract);
    return saved;
  }
  const session = () => ({ user, drive: { mode: inClaude ? 'claude' : 'embed', accountEmail: null }, keptInBrowser: true });
  const inUse = contract => [sources, links, documents].some(list => list.some(r => r.contract === contract));
  const mayOpen = c => (c.contract ? user.contracts.includes(c.contract) : MAY.certificate.includes(user.role));
  function keepCertificates() {
    try { localStorage.setItem(CERTIFICATES_KEY, JSON.stringify(certificates)); } catch { /* no browser storage */ }
    user = account(user.role);
  }
  function storeCertificate({ id, body }) {
    allow('certificate');
    const existing = certificates.find(c => c.id === id);
    if (existing && !mayOpen(existing)) fail(404, 'Not found.');
    const certificate = Certificate.saveCertificate(certificates, id, body, {
      newId: () => crypto.randomUUID(), user: user.name, inUse,
      mayUse: contract => user.contracts.includes(contract) || (!OWNED.has(contract) && !inUse(contract))
    });
    keepCertificates();
    return { certificate };
  }
  const routes = {
    'GET certificates': () => ({ certificates: certificates.filter(mayOpen) }),
    'POST certificates': storeCertificate,
    'POST certificates/:id': storeCertificate,
    'POST certificates/:id/move': ({ id, body }) => {
      const certificate = certificates.find(c => c.id === id && mayOpen(c)) || fail(404, 'Not found.');
      const item = Certificate.moveItem(certificate, body.item, body.move, { role: user.role, user: user.name, note: body.note });
      if (item.step === 'review') for (const d of documents) if (d.contract === certificate.contract && d.section === body.item && d.scan.result === 'passed') d.released = true;
      keepCertificates();
      return { item };
    },
    'DELETE certificates/:id': ({ id }) => {
      allow('certificate');
      certificates.some(c => c.id === id && mayOpen(c)) || fail(404, 'Not found.');
      Certificate.deleteCertificate(certificates, id, inUse);
      keepCertificates();
      return { ok: true };
    },
    'POST session': ({ body }) => { if (!USERS[body.role]) fail(400, 'Unknown demo role.'); user = account(body.role); return session(); },
    'GET sources': () => { allow('browse'); return { sources: sources.filter(s => user.contracts.includes(s.contract)).map(s => ({ ...s, manageable: manages(s) })) }; },
    'POST sources': async ({ body }) => {
      allow('connect'); inScope(body.contract);
      const section = body.section || '';
      let url;
      try { url = new URL(body.link.trim()); } catch { fail(400, 'Paste a full Google Drive link.'); }
      const id = (url.pathname.match(/\/(?:folders|d)\/([\w-]{10,100})/) || [])[1] || url.searchParams.get('id');
      if (!['drive.google.com', 'docs.google.com'].includes(url.hostname) || !/^[\w-]{10,100}$/.test(id || '')) fail(400, 'That is not a Google Drive folder or file link.');
      if (sources.some(s => s.driveId === id && s.contract === body.contract && s.section === section)) fail(409, 'This is already connected here.');
      const item = inClaude ? itemOf(dataOf(await callDrive('get_file_metadata', { fileId: id, excludeContentSnippets: true })))
        : { id, name: (body.name || '').trim() || 'Google Drive folder', mimeType: url.pathname.includes('/folders/') || url.pathname === '/open' ? FOLDER : '' };
      if (!item.name) fail(403, 'Google Drive will not open this item for you. Check the link, and that it has been shared with you.');
      const source = { id: crypto.randomUUID(), contract: body.contract, section, driveId: id, name: item.name, mimeType: item.mimeType, connectedBy: user.name, connectedByRole: user.role };
      sources.push(source);
      return { source };
    },
    'DELETE sources/:id': ({ id }) => { allow('connect'); manages(find(sources, id)) || fail(403, 'Only LTA or the party that connected this folder can disconnect it.'); sources = sources.filter(s => s.id !== id); links = links.filter(l => l.sourceId !== id); return { ok: true }; },
    'GET sources/:id/items': async ({ id, query }) => {
      allow('browse');
      const source = find(sources, id), known = itemsSeen(source);
      const folder = known.get(query.get('folder') || source.driveId) || fail(404, 'That folder is not part of this source.');
      const items = folder.mimeType === FOLDER ? await listFolder(folder.id) : [folder];
      const path = folder.id === source.driveId ? '' : `${folder.path}${folder.name}/`;
      for (const item of items) if (item.id !== source.driveId) known.set(item.id, { ...item, path });
      const filed = new Map([...links, ...documents].filter(r => r.contract === source.contract && r.driveId).map(r => [r.driveId, r.section]));
      return { items: items.map(i => ({ ...i, folder: i.mimeType === FOLDER, filed: filed.get(i.id) || null })) };
    },
    'GET sources/:id/view': async ({ id, query }) => {
      allow('browse');
      const item = itemsSeen(find(sources, id)).get(query.get('item'));
      if (!item || item.mimeType === FOLDER) fail(404, 'That file is not part of this source.');
      return show(item);
    },
    'POST sources/:id/import': async ({ id, body }) => {
      allow('add');
      const source = find(sources, id), item = itemsSeen(find(sources, id)).get(body.itemId);
      if (!item || item.mimeType === FOLDER) fail(404, 'That file is not part of this source.');
      return keep(item, { contract: source.contract, section: body.section, location: `${source.name}/${item.path}` });
    },
    'POST sources/:id/links': ({ id, body }) => {
      allow('add');
      const source = find(sources, id), known = itemsSeen(source);
      const sameContract = r => r.contract === source.contract;
      const linked = new Map(links.filter(sameContract).map(l => [l.driveId, l]));
      const stored = new Set(documents.filter(sameContract).map(d => d.driveId));
      let added = 0;
      for (const { itemId, section } of body.links) {
        const item = known.get(itemId) || fail(404, 'One of the files is not part of this source.');
        if (stored.has(itemId)) continue;
        const existing = linked.get(itemId);
        if (existing) { existing.section = section; continue; }
        const link = { id: crypto.randomUUID(), sourceId: id, contract: source.contract, section, driveId: itemId, title: item.name, mimeType: item.mimeType, size: item.size, location: `${source.name}/${item.path}`, addedBy: user.name };
        links.push(link);
        linked.set(itemId, link);
        added++;
      }
      return { added, already: body.links.length - added };
    },
    'GET links': () => ({ links: MAY.browse.includes(user.role) ? links.filter(l => user.contracts.includes(l.contract)) : [] }),
    'GET links/:id/view': ({ id }) => { allow('browse'); return show(linkItem(find(links, id))); },
    'POST links/:id/save': ({ id }) => {
      allow('add');
      const link = find(links, id);
      return keep(linkItem(link), { contract: link.contract, section: link.section, location: link.location });
    },
    'POST links/:id/move': ({ id, body }) => { allow('add'); find(links, id).section = body.section; return { ok: true }; },
    'POST documents/:id/move': ({ id, body }) => { allow('add'); find(documents, id).section = body.section; return { ok: true }; },
    'GET documents': () => ({ documents: documents.filter(canSee).slice().reverse() }),
    'POST documents': ({ body, query }) => {
      allow('add'); inScope(query.get('contract'));
      return addDocument(body, { contract: query.get('contract'), section: query.get('section'), title: query.get('title'), origin: 'Upload', location: '', driveId: null });
    },
    'POST documents/:id/release': ({ id, body }) => { allow('release'); const document = find(documents, id); passed(document.scan); document.released = body.released === true; return { document }; },
    'GET documents/:id/file': ({ id }) => {
      const document = find(documents, id);
      canSee(document) || fail(404, 'Not found.');
      passed(document.scan);
      return fileOf(id);
    }
  };

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    if (typeof input !== 'string' || !input.startsWith('api/')) return realFetch(input, options);
    const [path, search] = input.slice(4).split('?');
    const [resource, id, action] = path.split('/');
    const key = `${options.method || 'GET'} ${resource}${id ? '/:id' : ''}${action ? '/' + action : ''}`;
    try {
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
      const method = options.method || 'GET';
      const answer = await (routes[key] || (() => fail(404, 'Not found.')))({ id, body, query: new URLSearchParams(search) });
      if (method !== 'GET' && resource !== 'certificates' || action === 'move') await keepRecords();
      return answer instanceof Blob ? new Response(answer) : Response.json(answer);
    } catch (e) {
      if (!e.status) console.error(e);
      return Response.json({ error: e.status ? e.message : 'Something went wrong in Rectify. Try again.' }, { status: e.status || 500 });
    }
  };

  // Downloads come from this browser, so the link is answered here.
  document.addEventListener('click', async e => {
    const link = e.target.closest('a[href^="api/documents/"]');
    if (!link) return;
    e.preventDefault();
    const wanted = documents.find(d => d.id === link.getAttribute('href').split('/')[2]);
    if (wanted && canSee(wanted) && wanted.scan.result === 'passed') (window.saveFile || saveAs)(wanted.title, await fileOf(wanted.id));
  });
  function saveAs(filename, data) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: filename });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  if (!inClaude) return;

  // ---- Things a page inside Claude may not do by itself: dialogs and downloads ----
  window.alert = message => {
    const box = defModal({ title: 'Rectify', width: 440, body: '<p role="alert" style="margin:0;font-size:13.5px"></p>', footer: '<button class="btn primary" data-close>OK</button>' });
    box.el.querySelector('p').textContent = message;
    box.el.querySelector('.dm-foot button').focus();
  };

  window.saveFile = saveFile;
  async function saveFile(filename, data) {
    const downloads = await window.claude?.use('downloads');
    if (!downloads) return alert('This view cannot save files. Open the page in Claude while signed in.');
    try { await downloads.save({ filename, data }); }
    catch (e) { if (!/declin|cancel|denied/i.test(e.code || '')) alert('The file could not be saved: ' + e.message); }
  }
  if (window.XLSX) XLSX.writeFile = (workbook, filename) => {
    saveFile(filename, new Blob([XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })], { type: EXPORTS['application/vnd.google-apps.spreadsheet'].mime }));
  };
}
