// Google Drive connector.
//
// Reads folders and files that other parties have shared with us. Two modes:
//
//   account  Set GOOGLE_SERVICE_ACCOUNT_JSON (recommended for production) or
//            GOOGLE_API_KEY. Uses the official Drive API v3. With a service
//            account, a contractor shares a folder with the account's email
//            address exactly as they would with a colleague.
//   link     No credentials. Reads "anyone with the link" folders through
//            Google's public embedded folder view. That page is undocumented,
//            so treat this mode as suitable for demos only.
//
// The connector is read-only: it never writes to, or changes sharing on, Drive.
const crypto = require('crypto');

const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const API = 'https://www.googleapis.com/drive/v3/files';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const ID = /^[A-Za-z0-9_-]{10,100}$/;
const TIMEOUT_MS = 30000;

const OFFICE = 'application/vnd.openxmlformats-officedocument.';
// Google-native files have no bytes of their own, so they are exported.
const EXPORTS = {
  'application/vnd.google-apps.document': { ext: 'docx', path: 'document', mime: OFFICE + 'wordprocessingml.document' },
  'application/vnd.google-apps.spreadsheet': { ext: 'xlsx', path: 'spreadsheets', mime: OFFICE + 'spreadsheetml.sheet' },
  'application/vnd.google-apps.presentation': { ext: 'pptx', path: 'presentation', mime: OFFICE + 'presentationml.presentation' }
};
const MIME_BY_EXT = {
  pdf: 'application/pdf',
  xlsx: EXPORTS['application/vnd.google-apps.spreadsheet'].mime,
  docx: EXPORTS['application/vnd.google-apps.document'].mime,
  pptx: EXPORTS['application/vnd.google-apps.presentation'].mime,
  xls: 'application/vnd.ms-excel', doc: 'application/msword', csv: 'text/csv',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', zip: 'application/zip'
};

class DriveError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status || 502; }
}
const notShared = () => new DriveError('NOT_SHARED',
  'Google will not open this item for Rectify. Either the link is wrong, or it has not been shared with us.', 403);

function parseLink(input) {
  const text = String(input || '').trim();
  let url;
  try { url = new URL(text); } catch { throw new DriveError('BAD_LINK', 'Paste a full Google Drive link.', 400); }
  if (url.protocol !== 'https:' || !['drive.google.com', 'docs.google.com'].includes(url.hostname)) {
    throw new DriveError('BAD_LINK', 'That is not a Google Drive link.', 400);
  }
  const folder = url.pathname.match(/\/folders\/([^/]+)/);
  const file = url.pathname.match(/\/d\/([^/]+)/);
  const id = (folder && folder[1]) || (file && file[1]) || url.searchParams.get('id');
  if (!id || !ID.test(id)) throw new DriveError('BAD_LINK', 'That link does not point to a Drive folder or file.', 400);
  const native = Object.entries(EXPORTS).find(([, e]) => url.pathname.startsWith(`/${e.path}/`));
  return { id, kind: file ? 'file' : 'folder', mimeType: native ? native[0] : '' };
}

function decodeHtml(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] !== '#') return named[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

const guessMime = name => MIME_BY_EXT[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

function parseFolderPage(html) {
  const title = html.match(/<title>([\s\S]*?)<\/title>/);
  if (!title || !html.includes('flip-entries')) {
    throw new DriveError('UNEXPECTED_PAGE', 'Google returned a page Rectify does not recognise. Use a service account instead of link mode.');
  }
  const items = html.split('<div class="flip-entry"').slice(1).map(block => {
    const id = (block.match(/id="entry-([^"]+)"/) || [])[1];
    const href = decodeHtml((block.match(/<a href="([^"]+)"/) || [])[1] || '');
    const name = decodeHtml((block.match(/class="flip-entry-title">([\s\S]*?)<\/div>/) || [])[1] || '').trim();
    const native = Object.entries(EXPORTS).find(([, e]) => href.includes(`docs.google.com/${e.path}/`));
    const mimeType = /\/folders\//.test(href) ? FOLDER : native ? native[0] : guessMime(name);
    const modified = decodeHtml((block.match(/class="flip-entry-last-modified"><div>([\s\S]*?)<\/div>/) || [])[1] || '');
    return { id, name, mimeType, modified, size: null };
  }).filter(i => i.id && ID.test(i.id) && i.name);
  return { name: decodeHtml(title[1]).trim(), items };
}

function createDrive(env = process.env, fetchImpl = fetch) {
  const account = env.GOOGLE_SERVICE_ACCOUNT_JSON ? JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) : null;
  const apiKey = env.GOOGLE_API_KEY || '';
  const mode = account ? 'service-account' : apiKey ? 'api-key' : 'link';
  let token = { value: '', expires: 0 };

  async function request(url, options = {}) {
    let res;
    try {
      res = await fetchImpl(url, { redirect: 'follow', ...options, signal: AbortSignal.timeout(options.timeout || TIMEOUT_MS) });
    } catch (e) {
      throw new DriveError('UNREACHABLE', 'Rectify could not reach Google Drive. Check that this server is allowed to connect to google.com.');
    }
    if (res.ok && !/^https:\/\/accounts\.google\.com\//.test(res.url || '')) return res;
    await res.body?.cancel();
    if (res.status === 429) throw new DriveError('RATE_LIMITED', 'Google is limiting requests. Try again in a few minutes.', 503);
    if (res.ok || [401, 403, 404].includes(res.status)) throw notShared();
    throw new DriveError('GOOGLE_ERROR', `Google Drive returned an error (${res.status}).`);
  }

  async function accessToken() {
    if (token.expires > Date.now() + 60000) return token.value;
    const now = Math.floor(Date.now() / 1000);
    const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = part({ alg: 'RS256', typ: 'JWT' }) + '.' +
      part({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 });
    const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), account.private_key).toString('base64url');
    const res = await request(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` })
    });
    const body = await res.json();
    token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
    return token.value;
  }

  async function api(path, params, options = {}) {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries({ supportsAllDrives: 'true', ...params })) if (v) url.searchParams.set(k, v);
    const headers = account ? { Authorization: `Bearer ${await accessToken()}` } : { 'X-Goog-Api-Key': apiKey };
    return request(url.href, { ...options, headers });
  }

  const fromApi = f => {
    const target = f.mimeType === SHORTCUT ? f.shortcutDetails || {} : {};
    return {
      id: target.targetId || f.id, name: f.name, mimeType: target.targetMimeType || f.mimeType,
      modified: (f.modifiedTime || '').slice(0, 10), size: f.size ? Number(f.size) : null
    };
  };

  async function listFolder(id) {
    if (mode === 'link') {
      const res = await request(`https://drive.google.com/embeddedfolderview?id=${id}`).catch(e => {
        // Google answers 500 here for an item that is private or is not a folder.
        throw e.code === 'GOOGLE_ERROR' ? notShared() : e;
      });
      return parseFolderPage(await res.text());
    }
    const meta = await (await api(`/${id}`, { fields: 'id,name,mimeType' })).json();
    const items = [];
    let pageToken = '';
    do {
      const page = await (await api('', {
        q: `'${id}' in parents and trashed = false`, pageToken, pageSize: '1000', orderBy: 'folder,name_natural',
        includeItemsFromAllDrives: 'true',
        fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,shortcutDetails)'
      })).json();
      items.push(...page.files.map(fromApi));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return { name: meta.name, items };
  }

  async function getFile(id, mimeType) {
    if (mode !== 'link') {
      return fromApi(await (await api(`/${id}`, { fields: 'id,name,mimeType,size,modifiedTime,shortcutDetails' })).json());
    }
    const html = await (await request(`https://drive.google.com/file/d/${id}/view`)).text();
    const name = decodeHtml((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || '').trim();
    if (!name) throw notShared();
    return { id, name, mimeType: mimeType || guessMime(name), modified: '', size: null };
  }

  // Resolves to { name, mimeType, body } where body is a web ReadableStream.
  async function download(file) {
    const native = EXPORTS[file.mimeType];
    if (!native && file.mimeType.startsWith('application/vnd.google-apps.')) {
      throw new DriveError('UNSUPPORTED', 'This type of Google file cannot be imported.', 415);
    }
    const options = { timeout: 10 * 60000 };
    let res;
    if (mode === 'link') {
      res = await request(native
        ? `https://docs.google.com/${native.path}/d/${file.id}/export?format=${native.ext}`
        : `https://drive.usercontent.google.com/download?id=${file.id}&export=download&confirm=t`, options);
      // Google answers 200 with a web page when a download is refused or over quota.
      if (/text\/html/.test(res.headers.get('content-type') || '') && !/\.html?$/i.test(file.name)) {
        await res.body?.cancel();
        throw new DriveError('DOWNLOAD_REFUSED', 'Google did not allow this file to be downloaded. The owner may have turned off downloads.', 403);
      }
    } else if (native) {
      res = await api(`/${file.id}/export`, { mimeType: native.mime }, options);
    } else {
      res = await api(`/${file.id}`, { alt: 'media' }, options);
    }
    const suffix = native && !file.name.toLowerCase().endsWith('.' + native.ext) ? '.' + native.ext : '';
    return { name: file.name + suffix, mimeType: native ? native.mime : file.mimeType, body: res.body };
  }

  return { mode, accountEmail: account ? account.client_email : null, listFolder, getFile, download };
}

module.exports = { createDrive, parseLink, parseFolderPage, DriveError, FOLDER };
