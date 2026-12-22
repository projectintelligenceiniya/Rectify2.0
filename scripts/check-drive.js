// Checks a shared Google Drive link from this machine, using the same code as the app.
// Usage: npm run check:drive -- "https://drive.google.com/drive/folders/…"
const { createDrive, parseLink, FOLDER } = require('../lib/drive');

async function main() {
  const drive = createDrive();
  const target = parseLink(process.argv[2]);
  console.log(`Mode: ${drive.mode}`);
  let file = target.kind === 'file' ? await drive.getFile(target.id, target.mimeType) : null;
  const queue = file ? [] : [{ id: target.id, path: '' }];
  let folders = 0, files = 0;
  while (queue.length && folders < 25) {
    const { id, path } = queue.shift();
    const { name, items } = await drive.listFolder(id);
    folders++;
    console.log(`  ${path}${name}: ${items.length} items`);
    for (const item of items) {
      if (item.mimeType === FOLDER) queue.push({ id: item.id, path: `${path}${name}/` });
      else { files++; file ??= item; }
    }
  }
  if (!file) return console.log('Folders open, but there is no file to download.');
  const { name, body } = await drive.download(file);
  let size = 0;
  for await (const chunk of body) size += chunk.length;
  console.log(`Downloaded ${name}: ${size.toLocaleString()} bytes`);
  console.log(`PASS: ${folders} folders and ${files} files are readable${queue.length ? ' (stopped at 25 folders)' : ''}.`);
}
main().catch(e => { console.error(`FAIL: ${e.message}`); process.exitCode = 1; });
