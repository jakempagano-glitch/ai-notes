// store.js — IndexedDB persistence. No DOM access in this file, ever.

const DB_NAME = 'ai-notes';
// Bumped to 2 to add the actions store. onupgradeneeded creates any store that is
// missing, so existing databases gain it without losing notes.
const DB_VERSION = 2;
const STORES = ['subjects', 'subcategories', 'pages', 'notes', 'syntheses', 'actions'];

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
          if (name === 'subcategories' || name === 'actions') {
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

// ---- action items ----------------------------------------------------------

const RECURRENCES = [
  { id: 'none', label: 'Does not repeat' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'semiannual', label: 'Every 6 months' },
  { id: 'annual', label: 'Annually' },
];

function advanceDate(ts, recurrence) {
  const d = new Date(ts);
  switch (recurrence) {
    case 'daily': d.setDate(d.getDate() + 1); break;
    case 'weekly': d.setDate(d.getDate() + 7); break;
    case 'monthly': d.setMonth(d.getMonth() + 1); break;
    case 'quarterly': d.setMonth(d.getMonth() + 3); break;
    case 'semiannual': d.setMonth(d.getMonth() + 6); break;
    case 'annual': d.setFullYear(d.getFullYear() + 1); break;
    default: return null;
  }
  return d.getTime();
}

async function createAction({
  subjectId, text, due = null, recurrence = 'none',
  noteId = null, seriesId = null, visibleFrom = Date.now(),
}) {
  const a = {
    id: uid('act'),
    subjectId, text: String(text).trim(),
    status: 'open',
    createdAt: Date.now(),
    completedAt: null,
    due, recurrence,
    noteId,
    seriesId: seriesId || uid('series'),
    visibleFrom,
  };
  await store.put('actions', a);
  return a;
}

const listActions = () => store.all('actions');

// Items visible now: open items whose start date has arrived, plus completed ones,
// which stay on the list struck through rather than vanishing.
function visibleActions(all, now = Date.now()) {
  return all.filter((a) => a.status === 'done' || (a.visibleFrom || 0) <= now);
}

// Completing a recurring item spawns the NEXT occurrence, dated forward and hidden
// until then — so it reappears at the interval rather than immediately.
async function completeAction(action) {
  action.status = 'done';
  action.completedAt = Date.now();
  await store.put('actions', action);

  if (action.recurrence && action.recurrence !== 'none') {
    const base = action.due || action.completedAt;
    const next = advanceDate(base, action.recurrence);
    if (next) {
      await createAction({
        subjectId: action.subjectId,
        text: action.text,
        due: next,
        recurrence: action.recurrence,
        noteId: action.noteId,
        seriesId: action.seriesId,
        visibleFrom: next,
      });
    }
  }
  return action;
}

async function reopenAction(action) {
  action.status = 'open';
  action.completedAt = null;
  await store.put('actions', action);
  return action;
}
