// app.js — shell, router, and the screens needed for tasks 1-5.

// Loaded as classic scripts (see index.html) so this runs from a local file.
// store.js, canvas.js, markers.js, slice.js and mockai.js define the globals used below.

const app = document.getElementById('app');
const routes = {};
let state = {};

function go(name, params = {}) {
  location.hash = name + (params.id ? ':' + params.id : '');
}
function render() {
  // Tear down the previous screen's chip row so its window listeners die with it,
  // and clear any stray drag ghost before swapping screens.
  if (state.chips) { state.chips.detach(); state.chips = null; }
  document.querySelectorAll('.chip-ghost').forEach((g) => { g.style.display = 'none'; });
  Tour._teardown();   // coach marks are positioned against the outgoing screen

  const [name, id] = (location.hash.replace('#', '') || 'subjects').split(':');
  (routes[name] || routes.subjects)({ id });
}
window.addEventListener('hashchange', render);

const el = (html) => {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild;
};
const fmtDate = (ts) =>
  new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// ---------------------------------------------------------------- subjects --

routes.subjects = async () => {
  const subjects = await listSubjects();
  const rows = await Promise.all(subjects.map(async (s) => {
    const st = await subjectStats(s.id);
    return { s, ...st };
  }));

  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <h1>Subjects</h1>
        <button class="btn ghost" id="settings">Settings</button>
      </header>
      <div class="list" id="list"></div>
      <div class="fabs">
        <button class="btn ghost" id="newSubject">+ New subject</button>
        <button class="btn primary" id="newNote">New Note</button>
      </div>
    </div>`));

  const list = document.getElementById('list');
  if (!rows.length) {
    list.appendChild(el(`<div class="empty">
      <p>No subjects yet.</p>
      <p class="muted">Create one, or just hit New Note and make one as you go.</p>
    </div>`));
  }
  for (const { s, count, lastUpdated } of rows) {
    const card = el(`<button class="card">
      <div class="card-title"></div>
      <div class="card-meta">${count} note${count === 1 ? '' : 's'}${
        lastUpdated ? ' · ' + fmtDate(lastUpdated) : ''}</div>
    </button>`);
    card.querySelector('.card-title').textContent = s.name;
    card.addEventListener('click', () => go('subject', { id: s.id }));
    list.appendChild(card);
  }

  document.getElementById('newNote').onclick = () => go('note');
  document.getElementById('newSubject').onclick = async () => {
    const s = await newSubjectFlow();
    if (s) render();
  };
  document.getElementById('settings').onclick = () => go('settings');

  Tour.maybeStart('subjects');
};

// A modal, not prompt(). prompt() is a single line, cannot be styled, and is
// genuinely painful on an iPad keyboard.
function openModal(buildBody) {
  const back = el(`<div class="modal-back"><div class="modal"></div></div>`);
  const box = back.querySelector('.modal');
  document.body.appendChild(back);
  const close = () => back.remove();
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  buildBody(box, close);
  return close;
}

async function newSubjectFlow() {
  return new Promise((resolve) => {
    openModal((box, close) => {
      box.innerHTML = `
        <h2>New subject</h2>
        <label class="field-label">Subject name</label>
        <input class="field" id="subjName" placeholder="e.g. Portfolio, or Ritz New Orleans" autocomplete="off">
        <div class="modal-actions">
          <button class="btn ghost" id="cancel">Cancel</button>
          <button class="btn primary" id="next" disabled>Next</button>
        </div>`;

      const nameInput = box.querySelector('#subjName');
      const nextBtn = box.querySelector('#next');
      nameInput.addEventListener('input', () => {
        nextBtn.disabled = !nameInput.value.trim();
      });
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && nameInput.value.trim()) nextBtn.click();
      });
      setTimeout(() => nameInput.focus(), 50);

      box.querySelector('#cancel').onclick = () => { close(); resolve(null); };

      nextBtn.onclick = async () => {
        const name = nameInput.value.trim();
        nextBtn.disabled = true;
        nextBtn.textContent = 'Thinking…';
        const proposed = await ai.proposeSubcategories(name);
        step2(box, close, resolve, name, proposed);
      };
    });
  });
}

// Step 2 — one field per subcategory, stacked, each independently editable.
function step2(box, close, resolve, name, proposed) {
  box.innerHTML = `
    <h2>Subcategories</h2>
    <p class="muted small">Keep these high level — a handful of broad buckets, not
      one per topic. Specifics like "Q3" belong inside notes, not as folders.
      The AI can add more later if something genuinely doesn't fit.</p>
    <div class="sub-rows" id="rows"></div>
    <button class="btn ghost small addrow" id="add">+ Add subcategory</button>
    <div class="modal-actions">
      <button class="btn ghost" id="back2">Back</button>
      <button class="btn primary" id="create">Create subject</button>
    </div>`;

  const rows = box.querySelector('#rows');

  function addRow(value = '', focus = false) {
    const row = el(`<div class="sub-row">
      <input class="field" placeholder="Subcategory name" autocomplete="off">
      <button class="row-x" aria-label="Remove">×</button>
    </div>`);
    const input = row.querySelector('input');
    input.value = value;
    row.querySelector('.row-x').onclick = () => row.remove();
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addRow('', true); }
    });
    rows.appendChild(row);
    if (focus) input.focus();
  }

  proposed.forEach((p) => addRow(p));
  box.querySelector('#add').onclick = () => addRow('', true);

  box.querySelector('#back2').onclick = () => {
    close();
    resolve(newSubjectFlow());   // reopen at step 1
  };

  box.querySelector('#create').onclick = async () => {
    const names = [...rows.querySelectorAll('input')]
      .map((i) => i.value.trim())
      .filter(Boolean);
    const subject = await createSubject(name, names);
    close();
    resolve(subject);
  };
}

// ------------------------------------------------------------------- note --

routes.note = async () => {
  app.innerHTML = '';
  const screen = el(`
    <div class="screen note-screen">
      <header class="bar">
        <button class="btn ghost" id="back">Cancel</button>
        <div class="tools">
          <button class="tool selected" data-tool="pen">Pen</button>
          <button class="tool" data-tool="eraser">Eraser</button>
          <button class="tool" data-tool="undo">Undo</button>
          <button class="tool" data-tool="type">Keyboard</button>
        </div>
        <button class="btn primary" id="done" disabled>Done</button>
      </header>
      <div class="chiprow" id="chiprow"></div>
      <div class="penbar" id="penbar">
        <div class="swatches" id="swatches"></div>
        <div class="weights" id="weights"></div>
      </div>
      <div class="hint" id="hint">Pick a subject any time — tap a chip, or drag one onto the page to split it.</div>
      <div class="pagewrap" id="pagewrap">
        <div class="page" id="page">
          <div class="textlayer" id="textlayer"></div>
          <div class="overlay" id="overlay"></div>
        </div>
      </div>
    </div>`);
  app.appendChild(screen);

  const pageEl = document.getElementById('page');
  const ink = new InkCanvas(pageEl, { pageHeight: 1500 });
  const overlay = document.getElementById('overlay');
  const doneBtn = document.getElementById('done');
  const hint = document.getElementById('hint');

  const textLayer = new TextLayer(document.getElementById('textlayer'), {
    onChange: () => updateDone(),
  });

  // ---- pen options -------------------------------------------------------
  const COLORS = [
    { name: 'Ink',    hex: '#12203a' },
    { name: 'Blue',   hex: '#1d4ed8' },
    { name: 'Red',    hex: '#b91c1c' },
    { name: 'Green',  hex: '#15803d' },
    { name: 'Orange', hex: '#c2410c' },
    { name: 'Purple', hex: '#6d28d9' },
  ];
  const WEIGHTS = [
    { name: 'Fine',   w: 0.55, dot: 4 },
    { name: 'Medium', w: 1.0,  dot: 7 },
    { name: 'Bold',   w: 1.7,  dot: 10 },
    { name: 'Heavy',  w: 2.6,  dot: 14 },
  ];

  const swatches = document.getElementById('swatches');
  COLORS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (i === 0 ? ' selected' : '');
    b.style.background = c.hex;
    b.title = c.name;
    b.setAttribute('aria-label', c.name);
    b.addEventListener('click', () => {
      swatches.querySelectorAll('.swatch').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      ink.setColor(c.hex);
      selectTool('pen');            // choosing a colour implies drawing
    });
    swatches.appendChild(b);
  });

  const weights = document.getElementById('weights');
  WEIGHTS.forEach((wt, i) => {
    const b = document.createElement('button');
    b.className = 'weight' + (i === 1 ? ' selected' : '');
    b.title = wt.name;
    b.setAttribute('aria-label', wt.name);
    b.innerHTML = `<span style="width:${wt.dot}px;height:${wt.dot}px"></span>`;
    b.addEventListener('click', () => {
      weights.querySelectorAll('.weight').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      ink.setWeight(wt.w);
      selectTool('pen');
    });
    weights.appendChild(b);
  });
  ink.setWeight(WEIGHTS[1].w);

  state.note = { subject: null, markers: [] };

  const markerLayer = new MarkerLayer(overlay, {
    onChange: (ms) => { state.note.markers = ms; updateDone(); },
  });

  const chips = new ChipRow(document.getElementById('chiprow'), {
    getSubjects: listSubjects,
    getDropTarget: () => pageEl,
    onSelect: (s) => { state.note.subject = s; chips.setSelected(s.id); updateDone(); },
    onPlace: (s, y) => {
      if (!state.note.subject) { state.note.subject = s; chips.setSelected(s.id); }
      markerLayer.add(s, y);
      updateDone();
    },
    onNewSubject: async () => {
      const s = await newSubjectFlow();
      if (s) { state.note.subject = s; await chips.render(); chips.setSelected(s.id); updateDone(); }
    },
  });
  state.chips = chips;             // so the router can tear it down on navigate
  await chips.render();

  // One tap handler, two meanings, in priority order:
  //   armed chip  -> drop a subject marker here
  //   text mode   -> insert a typed block here
  pageEl.addEventListener('click', async (e) => {
    const r = pageEl.getBoundingClientRect();
    const y = e.clientY - r.top;

    if (chips.armed) {
      const subs = await listSubjects();
      const s = subs.find((x) => x.id === chips.armed);
      if (s) markerLayer.add(s, y);
      chips.disarm();
      return;
    }

    if (textLayer.active && !e.target.closest('.textblock')) {
      textLayer.addAt(y);
    }
  });

  function updateDone() {
    const hasSubject = !!state.note.subject || state.note.markers.length > 0;
    doneBtn.disabled = !hasSubject;
    hint.textContent = !hasSubject
      ? 'Pick a subject before you can finish — tap a chip, or drag one onto the page.'
      : textLayer.active
        ? 'Keyboard mode: tap anywhere on the page to start a text block.'
        : 'Drag another subject onto the page to split it there.';
    hint.classList.toggle('warn', !hasSubject);
  }
  updateDone();

  function selectTool(t) {
    screen.querySelectorAll('.tool').forEach((x) =>
      x.classList.toggle('selected', x.dataset.tool === t));
    // Pen options are only meaningful while drawing.
    document.getElementById('penbar').classList.toggle('hidden', t !== 'pen');
    if (t === 'type') {
      textLayer.setActive(true);
    } else {
      textLayer.setActive(false);
      ink.setMode(t);
    }
    updateDone();
  }

  screen.querySelectorAll('.tool').forEach((b) => {
    b.addEventListener('click', () => {
      const t = b.dataset.tool;
      if (t === 'undo') return ink.undo();
      selectTool(t);
    });
  });
  selectTool('pen');

  Tour.maybeStart('note');

  document.getElementById('back').onclick = () => go('subjects');
  doneBtn.onclick = () => {
    // Typed blocks are painted into the page image AND passed along as real text.
    const flat = ink.toImageCanvas((c, w, dpr) => textLayer.drawInto(c, w, dpr));
    let bands = computeBands(state.note.markers, ink.height, state.note.subject);
    if (!bands.length) return;
    bands = partitionText(textLayer.blocks, bands);
    const slices = sliceCanvas(flat, bands, ink.dpr);
    state.pending = {
      slices,
      pageDataUrl: flat.toDataURL('image/png'),
      pageHeight: ink.height,
      markers: state.note.markers,
      textBlocks: textLayer.blocks,
    };
    go('preview');
  };
};

// ---------------------------------------------------------------- preview --

routes.preview = async () => {
  const p = state.pending;
  if (!p) return go('subjects');

  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <button class="btn ghost" id="back">Back</button>
        <h1>${p.slices.length === 1 ? 'Review note' : `Review ${p.slices.length} notes`}</h1>
        <button class="btn primary" id="save">Save</button>
      </header>
      <p class="muted pad">Each band below becomes its own note. Go back and drag a
        marker if a split landed mid-thought.</p>
      <div class="bands" id="bands"></div>
    </div>`));

  const bands = document.getElementById('bands');
  p.slices.forEach((s, i) => {
    const card = el(`<div class="band">
      <div class="band-head"><span class="band-subject"></span>
        <span class="muted">band ${i + 1} of ${p.slices.length}</span></div>
      <img class="band-img" src="${s.dataUrl}" alt="">
    </div>`);
    card.querySelector('.band-subject').textContent = s.subjectName;
    bands.appendChild(card);
  });

  document.getElementById('back').onclick = () => history.back();
  document.getElementById('save').onclick = async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Processing…';

    const pageId = uid('page');
    await savePage({
      id: pageId, createdAt: Date.now(),
      canvasImage: p.pageDataUrl, markers: p.markers, pageHeight: p.pageHeight,
      textBlocks: p.textBlocks,
    });

    const subjects = await listSubjects();
    for (const s of p.slices) {
      const subject = subjects.find((x) => x.id === s.subjectId);
      const subs = await listSubcategories(s.subjectId);
      const result = await ai.processBand({
        subject, subcategories: subs, typedText: s.typedText,
      });
      await saveNote({
        id: uid('note'), pageId, subjectId: s.subjectId, createdAt: Date.now(),
        bandRect: { yStart: s.yStart, yEnd: s.yEnd },
        inkImage: s.dataUrl,
        inputMode: s.typedText ? 'mixed' : 'ink',
        transcript: result.transcript,
        summary: result.summary,
        subcategoryIds: result.subcategoryIds,
        status: 'processed',
        userCorrected: false,
        mock: !!result.mock,
      });
    }
    state.pending = null;
    go('subjects');
  };
};

// ---------------------------------------------------------------- subject --

routes.subject = async ({ id }) => {
  const subject = await store.get('subjects', id);
  if (!subject) return go('subjects');
  const subs = await listSubcategories(id);
  const notes = await notesForSubject(id);

  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <button class="btn ghost" id="back">Subjects</button>
        <h1 id="title"></h1>
        <span></span>
      </header>
      <div class="list" id="cards"></div>
    </div>`));
  document.getElementById('title').textContent = subject.name;

  const cards = document.getElementById('cards');
  for (const sc of subs) {
    const inSc = notes.filter((n) => (n.subcategoryIds || []).includes(sc.id));
    const last = inSc.reduce((m, n) => Math.max(m, n.createdAt), 0);
    const c = el(`<button class="card">
      <div class="card-title"></div>
      <div class="card-meta">${inSc.length} note${inSc.length === 1 ? '' : 's'}${
        last ? ' · ' + fmtDate(last) : ''}</div>
    </button>`);
    c.querySelector('.card-title').textContent = sc.name;
    c.addEventListener('click', () => go('subcat', { id: sc.id }));
    cards.appendChild(c);
  }

  const untagged = notes.filter((n) => !(n.subcategoryIds || []).length);
  if (untagged.length) {
    cards.appendChild(el(`<div class="muted pad">${untagged.length} note(s) not yet
      matched to a subcategory.</div>`));
  }
  document.getElementById('back').onclick = () => go('subjects');
};

// ----------------------------------------------------------------- subcat --

routes.subcat = async ({ id }) => {
  const sc = await store.get('subcategories', id);
  if (!sc) return go('subjects');
  const notes = (await notesForSubject(sc.subjectId))
    .filter((n) => (n.subcategoryIds || []).includes(id))
    .sort((a, b) => b.createdAt - a.createdAt);

  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <button class="btn ghost" id="back">Back</button>
        <h1 id="title"></h1>
        <span></span>
      </header>
      <div class="list" id="notes"></div>
    </div>`));
  document.getElementById('title').textContent = sc.name;

  const list = document.getElementById('notes');
  if (!notes.length) list.appendChild(el(`<div class="empty"><p>No notes here yet.</p></div>`));

  for (const n of notes) {
    const item = el(`<div class="note-item">
      <div class="note-date">${new Date(n.createdAt).toLocaleString()}</div>
      <div class="note-summary"></div>
      <button class="btn ghost small">Show full note</button>
      <div class="note-full hidden">
        <pre class="transcript"></pre>
        <img class="ink-thumb" src="${n.inkImage}" alt="Original handwriting">
      </div>
    </div>`);
    item.querySelector('.note-summary').textContent = n.summary;
    item.querySelector('.transcript').textContent = n.transcript;
    const full = item.querySelector('.note-full');
    item.querySelector('button').addEventListener('click', (e) => {
      full.classList.toggle('hidden');
      e.target.textContent = full.classList.contains('hidden')
        ? 'Show full note' : 'Hide';
    });
    list.appendChild(item);
  }
  document.getElementById('back').onclick = () => go('subject', { id: sc.subjectId });
};

// --------------------------------------------------------------- settings --

routes.settings = async () => {
  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <button class="btn ghost" id="back">Back</button>
        <h1>Settings</h1><span></span>
      </header>
      <div class="pad">
        <p class="muted">This build uses a <strong>mock AI</strong>. No API key is
          needed and nothing leaves your device. The Claude client arrives in task 7.</p>
        <button class="btn ghost" id="tutorial">Replay tutorial</button>
        <button class="btn ghost" id="export">Export all data</button>
        <button class="btn danger" id="clear">Clear all data</button>
      </div>
    </div>`));

  document.getElementById('back').onclick = () => go('subjects');
  document.getElementById('tutorial').onclick = () => Tour.restart();
  document.getElementById('export').onclick = async () => {
    const data = await store.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ai-notes-export.json';
    a.click();
  };
  document.getElementById('clear').onclick = async () => {
    if (confirm('Delete everything? This cannot be undone.')) {
      await store.clearAll();
      go('subjects');
    }
  };
};

render();
