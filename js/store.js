// store.js — IndexedDB persistence. No DOM access in this file, ever.

const DB_NAME = 'ai-notes';
const DB_VERSION = 1;
const STORES = ['subjects', 'subcategories', 'pages', 'notes', 'syntheses'];

let _db = null;

function openDb() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          const s = db.createObjectStore(name, { keyPath: 'id' });
          if (name === 'notes') {
            s.createIndex('subjectId', 'subjectId', { unique: false });
            s.createIndex('pageId', 'pageId', { unique: false });
          }
          if (name === 'subcategories') {
            s.createIndex('subjectId', 'subjectId', { unique: false });
          }
        }
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function tx(store, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (err) { reject(err); return; }
    t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
    t.onerror = () => reject(t.error);
  }));
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const store = {
  put: (name, obj) => tx(name, 'readwrite', (s) => s.put(obj)).then(() => obj),
  get: (name, id) => tx(name, 'readonly', (s) => s.get(id)),
  del: (name, id) => tx(name, 'readwrite', (s) => s.delete(id)),
  all: (name) => tx(name, 'readonly', (s) => s.getAll()),
  where: (name, index, value) =>
    tx(name, 'readonly', (s) => s.index(index).getAll(value)),

  async clearAll() {
    const db = await openDb();
    const t = db.transaction(STORES, 'readwrite');
    STORES.forEach((n) => t.objectStore(n).clear());
    return new Promise((res, rej) => {
      t.oncomplete = res;
      t.onerror = () => rej(t.error);
    });
  },

  async exportAll() {
    const out = {};
    for (const name of STORES) out[name] = await store.all(name);
    return out;
  },
};

// ---- domain helpers -------------------------------------------------------

async function createSubject(name, subcategoryNames = []) {
  const subject = { id: uid('subj'), name: name.trim(), createdAt: Date.now() };
  await store.put('subjects', subject);
  for (const n of subcategoryNames) {
    await store.put('subcategories', {
      id: uid('sub'), subjectId: subject.id, name: n.trim(),
      createdAt: Date.now(), createdBy: 'user',
    });
  }
  return subject;
}

const listSubjects = () => store.all('subjects');
const listSubcategories = (subjectId) =>
  store.where('subcategories', 'subjectId', subjectId);
const notesForSubject = (subjectId) =>
  store.where('notes', 'subjectId', subjectId);

async function subjectStats(subjectId) {
  const notes = await notesForSubject(subjectId);
  const last = notes.reduce((m, n) => Math.max(m, n.createdAt || 0), 0);
  return { count: notes.length, lastUpdated: last };
}

async function savePage(page) {
  await store.put('pages', page);
  return page;
}

async function saveNote(note) {
  await store.put('notes', note);
  return note;
}
