/* Rectify — storage layer.
 * Default adapter: IndexedDB in the visitor's own browser (no server).
 * For a shared deployment, replace this file with an adapter exposing the same methods
 * (see README.md → "Going multi-user"). */
(function () {
  'use strict';
  const DT = window.DT;
  const S = (DT.store = {});
  const DBN = 'rectify-v5';
  /* Databases from earlier builds. Their contents are not carried over: v2 defects had no Civil / E&M discipline,
   * v3 defects were numbered in one shared sequence instead of separately per discipline (C1… / E1…),
   * and in v4 the sample took the first numbers of each discipline instead of its own (S-C1… / S-E1…). */
  const RETIRED_DBS = ['defect-tracker-v1', 'rectify-v1', 'rectify-v2', 'rectify-v3', 'rectify-v4'];
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('Browser storage (IndexedDB) is not available.'));
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('defects', { keyPath: 'id' });
        db.createObjectStore('events', { keyPath: 'id' }).createIndex('defectId', 'defectId');
        db.createObjectStore('photos', { keyPath: 'hash' });
        db.createObjectStore('imports', { keyPath: 'id' });
        db.createObjectStore('contractors', { keyPath: 'id' });
        db.createObjectStore('outbox', { keyPath: 'id' });
        db.createObjectStore('kv', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const req = (r) => new Promise((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
  async function run(stores, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction(stores, mode);
      let out;
      Promise.resolve(fn(tx)).then((v) => (out = v), rej);
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('Storage transaction aborted'));
    });
  }
  const getAll = (store) => run([store], 'readonly', (tx) => req(tx.objectStore(store).getAll()));

  /* Writes a set of changes in one transaction, so a defect, its history entry,
   * its photos and the emails it triggers are saved together or not at all.
   * change = { defects: [], events: [], imports: [], outbox: [], media: Map(hash → {full, thumb, w, h}) } */
  async function commit(change) {
    const media = change.media || new Map();
    const existing = media.size ? new Set(await run(['photos'], 'readonly', (tx) => req(tx.objectStore('photos').getAllKeys()))) : new Set();
    return run(['defects', 'events', 'photos', 'imports', 'outbox'], 'readwrite', (tx) => {
      (change.defects || []).forEach((d) => tx.objectStore('defects').put(d));
      (change.events || []).forEach((e) => tx.objectStore('events').put(e));
      (change.imports || []).forEach((i) => tx.objectStore('imports').put(i));
      (change.outbox || []).forEach((m) => tx.objectStore('outbox').put(m));
      media.forEach((m, hash) => !existing.has(hash) && tx.objectStore('photos').put({ hash, full: m.full, thumb: m.thumb, w: m.w, h: m.h }));
    });
  }

  S.init = async () => {
    if (window.indexedDB) RETIRED_DBS.forEach((name) => indexedDB.deleteDatabase(name));
    /* ask the browser not to clear this site's data when the disk runs low */
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await open();
    return true;
  };

  /* key-value (settings, view preferences) */
  S.getKV = (k) => run(['kv'], 'readonly', (tx) => req(tx.objectStore('kv').get(k))).then((r) => (r ? r.v : undefined));
  S.setKV = (k, v) => run(['kv'], 'readwrite', (tx) => req(tx.objectStore('kv').put({ k, v })));

  /* defects and their history */
  S.getDefects = () => getAll('defects');
  S.getEvents = (defectId) =>
    run(['events'], 'readonly', (tx) => req(tx.objectStore('events').index('defectId').getAll(defectId))).then((a) => a.sort((x, y) => x.at - y.at));
  S.saveImports = (importRecs, defects, events, outbox, media) => commit({ imports: importRecs, defects, events, outbox, media });
  S.saveImport = (importRec, defects, events, outbox, media) => S.saveImports([importRec], defects, events, outbox, media);
  S.saveAction = (defect, event, outbox, media) => commit({ defects: [defect], events: [event], outbox, media });
  S.saveActions = (defects, events, outbox, media) => commit({ defects, events, outbox, media });
  S.getImports = () => getAll('imports').then((a) => a.sort((x, y) => y.at - x.at));

  /* contractor companies */
  S.getContractors = () => getAll('contractors').then((a) => a.sort((x, y) => x.createdAt - y.createdAt));
  S.putContractor = (c) => run(['contractors'], 'readwrite', (tx) => req(tx.objectStore('contractors').put(c)));
  S.deleteContractor = (id) => run(['contractors'], 'readwrite', (tx) => req(tx.objectStore('contractors').delete(id)));

  /* email outbox */
  S.getOutbox = () => getAll('outbox').then((a) => a.sort((x, y) => y.at - x.at));
  S.markSent = (id, at) =>
    run(['outbox'], 'readwrite', async (tx) => {
      const os = tx.objectStore('outbox');
      const m = await req(os.get(id));
      if (m) os.put(Object.assign(m, { sentAt: at }));
    });

  /* photos */
  const urlCache = new Map();
  S.photoURL = async (hash, size) => {
    const ck = hash + size;
    if (urlCache.has(ck)) return urlCache.get(ck);
    const p = await run(['photos'], 'readonly', (tx) => req(tx.objectStore('photos').get(hash)));
    if (!p) return '';
    const u = URL.createObjectURL(size === 'full' ? p.full : p.thumb);
    urlCache.set(ck, u);
    return u;
  };

  /* Removes the given defects with their history, the emails that are only about them, the given upload
   * records, and every photo that no remaining defect uses. */
  S.removeDefects = (defectIds, importIds) => {
    const gone = new Set(defectIds);
    return run(['defects', 'events', 'photos', 'imports', 'outbox'], 'readwrite', async (tx) => {
      const store = (name) => tx.objectStore(name);
      const [defects, events, outbox, photoKeys] = await Promise.all([req(store('defects').getAll()), req(store('events').getAll()), req(store('outbox').getAll()), req(store('photos').getAllKeys())]);
      const kept = new Set();
      defects.forEach((d) => (gone.has(d.id) ? store('defects').delete(d.id) : d.photos.forEach((p) => kept.add(p.hash))));
      events.forEach((e) => gone.has(e.defectId) && store('events').delete(e.id));
      outbox.forEach((m) => m.defectIds.every((id) => gone.has(id)) && store('outbox').delete(m.id));
      (importIds || []).forEach((id) => store('imports').delete(id));
      photoKeys.forEach((hash) => {
        if (kept.has(hash)) return;
        store('photos').delete(hash);
        ['thumb', 'full'].forEach((size) => {
          const url = urlCache.get(hash + size);
          if (url) URL.revokeObjectURL(url);
          urlCache.delete(hash + size);
        });
      });
    });
  };

  /* Deletes every defect, its history, photos, imports and emails. Contractors and settings are kept. */
  S.wipeDefects = async () => {
    await run(['defects', 'events', 'photos', 'imports', 'outbox'], 'readwrite', (tx) => ['defects', 'events', 'photos', 'imports', 'outbox'].forEach((n) => tx.objectStore(n).clear()));
    urlCache.forEach((u) => URL.revokeObjectURL(u));
    urlCache.clear();
  };

  S.usage = async () => {
    try {
      const e = await navigator.storage.estimate();
      return { used: e.usage, quota: e.quota };
    } catch (e) {
      return null;
    }
  };
})();
