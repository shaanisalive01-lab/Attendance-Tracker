// Proofs live in IndexedDB on this phone (photos are too big for localStorage).
const DB = 'attendance-proofs', STORE = 'proofs';
const keys = new Set();

const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
function open() {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
  return done(req);
}
async function run(mode, fn) {
  const db = await open();
  try { return await done(fn(db.transaction(STORE, mode).objectStore(STORE))); } finally { db.close(); }
}

export const hasProof = (key) => keys.has(key);
export const getProof = (key) => run('readonly', (s) => s.get(key));
export const allProofs = () => run('readonly', (s) => s.getAll());
export async function saveProof(rec) { await run('readwrite', (s) => s.put(rec)); keys.add(rec.key); }
export async function deleteProof(key) { await run('readwrite', (s) => s.delete(key)); keys.delete(key); }
export async function loadProofKeys() { (await run('readonly', (s) => s.getAllKeys())).forEach((k) => keys.add(k)); }
export const wipeProofs = () => new Promise((ok) => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => ok(); });
