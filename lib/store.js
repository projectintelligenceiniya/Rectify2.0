// File store for the demo: metadata in one JSON file, documents beside it.
// Replace with Postgres and object storage in production; the methods are the seam.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

class TooLargeError extends Error {}

function createStore(dir, maxBytes) {
  const files = path.join(dir, 'files');
  const dbPath = path.join(dir, 'db.json');
  fs.mkdirSync(files, { recursive: true });
  const db = { certificates: [], sources: [], links: [], documents: [], ...(fs.existsSync(dbPath) && JSON.parse(fs.readFileSync(dbPath, 'utf8'))) };

  function save() {
    fs.writeFileSync(dbPath + '.tmp', JSON.stringify(db, null, 2));
    fs.renameSync(dbPath + '.tmp', dbPath);
  }

  // Streams a body to disk, hashing as it goes, so large files never sit in memory.
  async function writeFile(body) {
    const id = crypto.randomUUID();
    const target = path.join(files, id);
    const hash = crypto.createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk, _enc, done) {
        size += chunk.length;
        if (size > maxBytes) return done(new TooLargeError());
        hash.update(chunk);
        done(null, chunk);
      }
    });
    try {
      await pipeline(body instanceof Readable ? body : Readable.fromWeb(body), meter, fs.createWriteStream(target));
    } catch (e) {
      fs.rmSync(target, { force: true });
      throw e;
    }
    return { id, size, sha256: hash.digest('hex') };
  }

  return {
    db, save, writeFile,
    pathOf: id => path.join(files, id),
    removeFile: id => fs.rmSync(path.join(files, id), { force: true }),
    readFile: id => fs.createReadStream(path.join(files, id))
  };
}

module.exports = { createStore, TooLargeError };
