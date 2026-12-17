/**
 * MaapLekh Mobile Offline Storage (`window.MLStore`)
 * Stores loaded pack, site calibration, preferences, and field records (with photos) in IndexedDB.
 */
(function (root) {
  'use strict';

  const DB_NAME = 'maaplekh_field_db';
  const DB_VER = 1;
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!root.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      const req = root.indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB error'));
    });
    return dbPromise;
  }

  async function withStore(name, mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const st = tx.objectStore(name);
      const req = fn(st);
      let resVal;
      if (req) req.onsuccess = () => { resVal = req.result; };
      tx.oncomplete = () => resolve(resVal);
      tx.onerror = () => reject(tx.error || new Error('Transaction failed'));
    });
  }

  const lsKey = (k) => 'ml_field_meta_' + k;

  async function getMeta(key) {
    try {
      return await withStore('meta', 'readonly', (st) => st.get(key));
    } catch (_) {
      try { const v = root.localStorage.getItem(lsKey(key)); return v ? JSON.parse(v) : undefined; } catch (__) { return undefined; }
    }
  }

  async function setMeta(key, val) {
    try {
      await withStore('meta', 'readwrite', (st) => st.put(val, key));
    } catch (_) {
      try { root.localStorage.setItem(lsKey(key), JSON.stringify(val)); } catch (__) {}
    }
  }

  async function getAllRecords() {
    try {
      const list = await withStore('records', 'readonly', (st) => st.getAll());
      return (list || []).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    } catch (_) {
      try { return JSON.parse(root.localStorage.getItem('ml_field_records') || '[]'); } catch (__) { return []; }
    }
  }

  async function putRecord(rec) {
    try {
      await withStore('records', 'readwrite', (st) => st.put(rec));
    } catch (_) {
      const list = await getAllRecords();
      const idx = list.findIndex((r) => r.id === rec.id);
      if (idx >= 0) list[idx] = rec; else list.unshift(rec);
      root.localStorage.setItem('ml_field_records', JSON.stringify(list));
    }
  }

  async function deleteRecord(id) {
    try {
      await withStore('records', 'readwrite', (st) => st.delete(id));
    } catch (_) {
      const list = (await getAllRecords()).filter((r) => r.id !== id);
      root.localStorage.setItem('ml_field_records', JSON.stringify(list));
    }
  }

  async function clearRecords() {
    try {
      await withStore('records', 'readwrite', (st) => st.clear());
    } catch (_) {
      root.localStorage.removeItem('ml_field_records');
    }
  }

  root.MLStore = {
    getMeta,
    setMeta,
    getAllRecords,
    putRecord,
    deleteRecord,
    clearRecords
  };
})(window);
