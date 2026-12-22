// Stands in for Google in tests. The folder markup copies the structure Google
// served on 22 Dec 2026; names and contents are invented.
const X = 'https://drive.google.com';
const FOLDERS = {
  rootfolder01: { title: 'Depot Operator', items: [['folder', 'commentfold01', '1.HOTO comment sheets'], ['folder', 'manualfold001', '2.O&amp;M manual &amp; Training'], ['folder', 'emptyfold0001', '6.Empty']] },
  commentfold01: { title: '1.HOTO comment sheets', items: [['file', 'registerxls01', 'Depot HOTO register.xlsx'], ['file', 'registerpdf01', 'Depot HOTO &quot;final&quot;.pdf'], ['doc', 'nativedoc0001', 'Meeting notes'], ['file', 'blockedfile01', 'No downloads.pdf'], ['file', 'hugefile00001', 'Huge.zip']] },
  manualfold001: { title: '2.O&amp;M manual &amp; Training', items: [] },
  emptyfold0001: { title: '6.Empty', items: [] },
  otherfolder01: { title: 'Someone else', items: [['file', 'secretfile001', 'Secret.pdf']] }
};
const href = { folder: id => `${X}/drive/folders/${id}`, file: id => `${X}/file/d/${id}/view?usp=drive_web`, doc: id => `https://docs.google.com/document/d/${id}/edit?usp=drive_web` };
const page = f => `<!DOCTYPE html><html><head><title>${f.title}</title></head><body><div class="flip-entries">${f.items.map(([kind, id, name]) =>
  `<div class="flip-entry" id="entry-${id}" tabindex="0" role="link"><div class="flip-entry-info"><a href="${href[kind](id)}" target="_blank"><div class="flip-entry-list-icon"></div><div class="flip-entry-title">${name}</div></a></div><div class="flip-entry-last-modified"><div>Mar 15</div></div></div>`).join('')}</div></body></html>`;

function reply(body, { status = 200, type = 'text/html; charset=utf-8', url = '' } = {}) {
  const res = new Response(body, { status, headers: { 'content-type': type } });
  Object.defineProperty(res, 'url', { value: url });
  return res;
}

function createFakeGoogle(files = {}) {
  const contents = { registerxls01: 'PK register v1', registerpdf01: '%PDF-1.7 one', hugefile00001: 'x'.repeat(5000), ...files };
  const calls = [];
  async function fetchImpl(input) {
    const url = new URL(input);
    calls.push(url.href);
    if (url.pathname === '/embeddedfolderview') {
      const folder = FOLDERS[url.searchParams.get('id')];
      if (url.searchParams.get('id') === 'privatefold01') return reply('Error', { status: 500, url: url.href });
      return folder ? reply(page(folder), { url: url.href }) : reply('Not found', { status: 404, url: url.href });
    }
    if (url.hostname === 'drive.usercontent.google.com') {
      const id = url.searchParams.get('id');
      if (id === 'blockedfile01') return reply('<html>Quota exceeded</html>', { url: url.href });
      return contents[id] ? reply(contents[id], { type: 'application/octet-stream', url: url.href }) : reply('', { status: 404, url: url.href });
    }
    if (url.hostname === 'docs.google.com') return reply('PK exported', { type: 'application/octet-stream', url: url.href });
    if (url.pathname === '/file/d/registerpdf01/view') return reply('<meta property="og:title" content="Depot HOTO.pdf">', { url: url.href });
    if (url.pathname.startsWith('/file/d/private')) return reply('<html>Sign in</html>', { url: 'https://accounts.google.com/v3/signin' });
    return reply('', { status: 404, url: url.href });
  }
  return { fetchImpl, contents, calls };
}
module.exports = { createFakeGoogle, reply };
