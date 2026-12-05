// Lokale Speicherung in IndexedDB (Bücher, Regale, Fotos, Einstellungen)
import { activeProfile } from './profiles.js';
const DB_NAME = activeProfile().db;
const DB_VER = 1;
let dbp;

function openNamed(name) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('books', { keyPath: 'id' });
      d.createObjectStore('shelves', { keyPath: 'id' });
      d.createObjectStore('photos', { keyPath: 'key' });
      d.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function open() { return (dbp ||= openNamed(DB_NAME)); }

// Buch (mit Fotos) in die Datenbank eines anderen Profils schreiben
export async function putBookInto(dbName, book, photoRecs) {
  const d = await openNamed(dbName);
  try {
    await new Promise((res, rej) => {
      const t = d.transaction(['books', 'photos'], 'readwrite');
      t.objectStore('books').put(book);
      photoRecs.forEach(p => t.objectStore('photos').put(p));
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  } finally { d.close(); }
}
export async function photosOfBooks(ids) {
  const set = new Set(ids);
  const all = await tx('photos', 'readonly', s => s.getAll());
  return all.filter(p => set.has(p.bookId));
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}

export const db = {
  all: store => tx(store, 'readonly', s => s.getAll()),
  get: (store, key) => tx(store, 'readonly', s => s.get(key)),
  put: (store, val) => tx(store, 'readwrite', s => s.put(val)),
  del: (store, key) => tx(store, 'readwrite', s => s.delete(key)),
  clear: store => tx(store, 'readwrite', s => s.clear()),
  async putMany(store, vals) {
    if (!vals.length) return;
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      vals.forEach(v => s.put(v));
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
  async delPhotosOfBook(bookId) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction('photos', 'readwrite');
      const s = t.objectStore('photos');
      const rq = s.getAllKeys();
      rq.onsuccess = () => rq.result.filter(k => String(k).startsWith(bookId + ':')).forEach(k => s.delete(k));
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
};
