/**
 * Lightweight IndexedDB store for heavy snapshot & profileHistory blobs (100k+ accounts).
 * Automatically falls back to an in-memory Map in Node/SSR test environments.
 */

const DB_NAME = 'odyssey_social_pa_db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots_store';
const memoryFallback = new Map();

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet(key) {
  if (!hasIndexedDb()) return memoryFallback.get(key) ?? null;
  try {
    const db = await openDb();
    if (!db) return memoryFallback.get(key) ?? null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

export async function idbSet(key, value) {
  if (!hasIndexedDb()) {
    memoryFallback.set(key, value);
    return value;
  }
  try {
    const db = await openDb();
    if (!db) {
      memoryFallback.set(key, value);
      return value;
    }
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(value, key);
      req.onsuccess = () => resolve(value);
      req.onerror = () => reject(req.error);
    });
  } catch {
    memoryFallback.set(key, value);
    return value;
  }
}

export async function idbDelete(key) {
  memoryFallback.delete(key);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}
