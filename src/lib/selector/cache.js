// Parsed catalogues are cached in their own IndexedDB database, keyed by the catalogue file id.
// Only the catalogue PDFs themselves live in the Document Library (slot `lib-catalogues`, cloud-synced);
// any browser re-reads a PDF it has no cache for.
export const CATALOGUE_SLOT = 'lib-catalogues';
export const READER_VERSION = 4;

const DB = 'pump-selector';
const STORE = 'catalogues';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'fileId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
  });
}

export async function getParsed(fileId) {
  try {
    const rec = await tx('readonly', (s) => s.get(fileId));
    return rec && rec.version === READER_VERSION ? rec.data : null;
  } catch {
    return null;
  }
}

export async function putParsed(fileId, data) {
  try {
    await tx('readwrite', (s) => s.put({ fileId, version: READER_VERSION, data }));
  } catch {
    /* memory only */
  }
}

export async function dropParsed(fileId) {
  try {
    await tx('readwrite', (s) => s.delete(fileId));
  } catch {
    /* ignore */
  }
}

const FORM_KEY = 'gl-selector-v1';
export function loadForm() {
  try {
    return JSON.parse(localStorage.getItem(FORM_KEY) || 'null');
  } catch {
    return null;
  }
}
export function saveForm(f) {
  try {
    localStorage.setItem(FORM_KEY, JSON.stringify(f));
  } catch {
    /* ignore */
  }
}
