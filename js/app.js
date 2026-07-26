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
      <div class="list" id="list">
        <div id="todoBlock"></div>
        <h2 class="section-h">Subjects</h2>
      </div>
      <div class="fabs">
        <button class="btn ghost" id="newSubject">+ New subject</button>
        <button class="btn primary" id="newNote">New Note</button>
      </div>
    </div>`));

  await renderTodoBlock(document.getElementById('todoBlock'), { compact: true });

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

// ------------------------------------------------------------- to-do list --
// Action items are cross-subject by nature: what you owe people does not respect
// folder boundaries. So they live in one list, grouped by subject, and lead the
// home screen rather than hiding a tap away.

async function renderTodoBlock(host, { compact = false } = {}) {
  const all = await listActions();
  const now = Date.now();
  const shown = visibleActions(all, now);
  const subjects = await listSubjects();
  const byId = Object.fromEntries(subjects.map((s) => [s.id, s]));

  const open = shown.filter((a) => a.status === 'open');
  const done = shown.filter((a) => a.status === 'done');

  host.innerHTML = '';
  const wrap = el(`<div class="todo-block">
    <div class="todo-head">
      <h2 class="section-h">To do${open.length ? ` <span class="count">${open.length}</span>` : ''}</h2>
      <div class="todo-head-actions">
        <button class="btn ghost small" id="addTodo">+ Add</button>
        ${compact ? '<button class="btn ghost small" id="allTodos">Open list</button>' : ''}
      </div>
    </div>
    <div class="todo-groups" id="groups"></div>
  </div>`);
  host.appendChild(wrap);

  const groups = wrap.querySelector('#groups');

  if (!open.length && !done.length) {
    groups.appendChild(el(`<div class="todo-empty muted">
      Nothing to do yet. Action items are pulled out of your notes automatically —
      or add one yourself.
    </div>`));
  }

  // Group by subject, subjects alphabetical, undated last within each group.
  const order = [...new Set(shown.map((a) => a.subjectId))]
    .sort((a, b) => (byId[a]?.name || '').localeCompare(byId[b]?.name || ''));

  for (const sid of order) {
    let items = shown.filter((a) => a.subjectId === sid);
    if (compact) items = items.filter((a) => a.status === 'open');
    if (!items.length) continue;

    items.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      if (a.due && b.due) return a.due - b.due;
      if (a.due) return -1;
      if (b.due) return 1;
      return a.createdAt - b.createdAt;
    });

    const g = el(`<div class="todo-group">
      <div class="todo-subject"></div>
      <div class="todo-items"></div>
    </div>`);
    g.querySelector('.todo-subject').textContent = byId[sid]?.name || 'Unassigned';
    const list = g.querySelector('.todo-items');

    for (const a of items) {
      const overdue = a.status === 'open' && a.due && a.due < now;
      const row = el(`<div class="todo-item ${a.status === 'done' ? 'done' : ''}">
        <button class="check" aria-label="Toggle complete">${a.status === 'done' ? '✓' : ''}</button>
        <div class="todo-text"></div>
        <div class="todo-meta"></div>
      </div>`);
      row.querySelector('.todo-text').textContent = a.text;

      const meta = row.querySelector('.todo-meta');
      if (a.due) {
        const d = el(`<span class="due ${overdue ? 'overdue' : ''}"></span>`);
        d.textContent = new Date(a.due).toLocaleDateString(undefined,
          { month: 'short', day: 'numeric' });
        meta.appendChild(d);
      }
      if (a.recurrence && a.recurrence !== 'none') {
        const r = el(`<span class="repeat" title="Repeats"></span>`);
        r.textContent = '↻ ' + (RECURRENCES.find((x) => x.id === a.recurrence)?.label || '');
        meta.appendChild(r);
      }

      row.querySelector('.check').onclick = async () => {
        if (a.status === 'done') await reopenAction(a);
        else await completeAction(a);
        renderTodoBlock(host, { compact });
      };
      list.appendChild(row);
    }
    groups.appendChild(g);
  }

  if (compact && done.length) {
    groups.appendChild(el(`<div class="muted small pad-sm">
      ${done.length} completed — see the full list.</div>`));
  }

  wrap.querySelector('#addTodo').onclick = async () => {
    const made = await addTodoFlow();
    if (made) renderTodoBlock(host, { compact });
  };
  const allBtn = wrap.querySelector('#allTodos');
  if (allBtn) allBtn.onclick = () => go('todos');
}

routes.todos = async () => {
  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <button class="btn ghost" id="back">Subjects</button>
        <h1>To do</h1>
        <span></span>
      </header>
      <div class="list" id="host"></div>
    </div>`));
  await renderTodoBlock(document.getElementById('host'), { compact: false });
  document.getElementById('back').onclick = () => go('subjects');
};

async function addTodoFlow() {
  const subjects = await listSubjects();
  if (!subjects.length) {
    alert('Create a subject first — every to-do belongs to one.');
    return null;
  }
  return new Promise((resolve) => {
    openModal((box, close) => {
      box.innerHTML = `
        <h2>New to-do</h2>
        <label class="field-label">What needs doing?</label>
        <input class="field" id="txt" placeholder="e.g. Chase the GC for the roof bid" autocomplete="off">
        <label class="field-label">Subject</label>
        <select class="field" id="subj"></select>
        <label class="field-label">Due date (optional)</label>
        <input class="field" id="due" type="date">
        <label class="field-label">Repeat</label>
        <select class="field" id="rec"></select>
        <div class="modal-actions">
          <button class="btn ghost" id="cancel">Cancel</button>
          <button class="btn primary" id="save" disabled>Add</button>
        </div>`;

      const txt = box.querySelector('#txt');
      const saveBtn = box.querySelector('#save');
      txt.addEventListener('input', () => { saveBtn.disabled = !txt.value.trim(); });
      setTimeout(() => txt.focus(), 50);

      const subjSel = box.querySelector('#subj');
      subjects.forEach((s) => {
        const o = document.createElement('option');
        o.value = s.id; o.textContent = s.name;
        subjSel.appendChild(o);
      });

      const recSel = box.querySelector('#rec');
      RECURRENCES.forEach((r) => {
        const o = document.createElement('option');
        o.value = r.id; o.textContent = r.label;
        recSel.appendChild(o);
      });

      box.querySelector('#cancel').onclick = () => { close(); resolve(null); };
      saveBtn.onclick = async () => {
        const dueVal = box.querySelector('#due').value;
        const a = await createAction({
          subjectId: subjSel.value,
          text: txt.value,
          due: dueVal ? Date.parse(dueVal + 'T12:00:00') : null,
          recurrence: recSel.value,
        });
        close();
        resolve(a);
      };
    });
  });
}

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
    const created = [];

    for (let i = 0; i < p.slices.length; i++) {
      const s = p.slices[i];
      e.target.textContent = p.slices.length > 1
        ? `Processing ${i + 1} of ${p.slices.length}…` : 'Processing…';

      const subject = subjects.find((x) => x.id === s.subjectId);
      const subs = await listSubcategories(s.subjectId);

      // The note is written BEFORE the API is touched. A failed or offline call can
      // then only downgrade it to pending — it can never lose the ink.
      const note = {
        id: uid('note'), pageId, subjectId: s.subjectId, createdAt: Date.now(),
        bandRect: { yStart: s.yStart, yEnd: s.yEnd },
        inkImage: s.dataUrl,
        typedText: s.typedText || '',
        inputMode: s.typedText ? 'mixed' : 'ink',
        transcript: '', summary: '', subcategoryIds: [],
        status: 'pending', userCorrected: false, mock: false,
      };
      await saveNote(note);

      try {
        const result = await ai.processBand({
          subject, subcategories: subs,
          imageDataUrl: s.dataUrl, typedText: s.typedText,
        });
        Object.assign(note, {
          transcript: result.transcript,
          summary: result.summary,
          subcategoryIds: result.subcategoryIds,
          proposedSubcategory: result.proposedSubcategory || null,
          status: 'processed',
          mock: !!result.mock,
        });
        for (const item of result.actionItems || []) {
          await createAction({
            subjectId: s.subjectId, text: item.text,
            due: item.due || null, noteId: note.id,
          });
        }
      } catch (err) {
        Object.assign(note, {
          status: 'failed',
          error: String(err.message || err),
          summary: navigator.onLine
            ? 'Not transcribed yet — the last attempt failed. Your writing is safe and it will retry.'
            : 'Saved offline. It will transcribe automatically when you reconnect.',
        });
      }
      await saveNote(note);
      created.push(note);
    }

    state.pending = null;
    state.review = created.map((n) => n.id);
    go('confirm');
  };
};

// ---------------------------------------------------------------- confirm --
// Shows what was filed and lets tags be corrected on the spot. Corrections are the
// cheapest signal we get about classification quality, so they are recorded.

routes.confirm = async () => {
  const ids = state.review || [];
  if (!ids.length) return go('subjects');
  const notes = (await Promise.all(ids.map((id) => store.get('notes', id)))).filter(Boolean);

  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <span></span>
        <h1>${notes.length === 1 ? 'Note saved' : `${notes.length} notes saved`}</h1>
        <button class="btn primary" id="finish">Done</button>
      </header>
      <div class="list" id="cards"></div>
    </div>`));

  const cards = document.getElementById('cards');
  const subjects = await listSubjects();

  for (const n of notes) {
    const subject = subjects.find((s) => s.id === n.subjectId);
    const subs = await listSubcategories(n.subjectId);
    const card = el(`<div class="note-item">
      <div class="note-date"></div>
      ${n.status === 'processed' ? '' :
        `<div class="pill">${n.status === 'failed'
          ? 'Not transcribed — will retry' : 'Pending'}</div>`}
      <div class="note-summary"></div>
      <div class="tag-label muted small">Filed under — tap to change</div>
      <div class="tags"></div>
      <details class="tr-details"><summary>Transcript</summary>
        <pre class="transcript"></pre></details>
    </div>`);

    card.querySelector('.note-date').textContent = subject ? subject.name : '';
    card.querySelector('.note-summary').textContent = n.summary || '(no summary yet)';
    card.querySelector('.transcript').textContent =
      n.transcript || '(nothing transcribed yet)';

    const tags = card.querySelector('.tags');
    if (!subs.length) {
      tags.appendChild(el(`<span class="muted small">No subcategories yet.</span>`));
    }
    for (const sc of subs) {
      const on = (n.subcategoryIds || []).includes(sc.id);
      const t = document.createElement('button');
      t.className = 'tag' + (on ? ' on' : '');
      t.textContent = sc.name;
      t.onclick = async () => {
        const set = new Set(n.subcategoryIds || []);
        if (set.has(sc.id)) set.delete(sc.id); else set.add(sc.id);
        n.subcategoryIds = [...set];
        n.userCorrected = true;
        t.classList.toggle('on');
        await saveNote(n);
      };
      tags.appendChild(t);
    }

    // A proposed new subcategory is surfaced for approval, never created silently.
    if (n.proposedSubcategory) {
      const row = el(`<div class="proposed">
        <span></span>
        <button class="btn ghost small" data-acc>Add it</button>
        <button class="btn ghost small" data-rej>No thanks</button>
      </div>`);
      row.querySelector('span').textContent =
        `Suggested new subcategory: "${n.proposedSubcategory}"`;
      row.querySelector('[data-acc]').onclick = async () => {
        const sc = await store.put('subcategories', {
          id: uid('sub'), subjectId: n.subjectId,
          name: n.proposedSubcategory, createdAt: Date.now(), createdBy: 'ai',
        });
        n.subcategoryIds = [...(n.subcategoryIds || []), sc.id];
        n.proposedSubcategory = null;
        await saveNote(n);
        routes.confirm();
      };
      row.querySelector('[data-rej]').onclick = async () => {
        n.proposedSubcategory = null;
        await saveNote(n);
        row.remove();
      };
      card.appendChild(row);
    }

    cards.appendChild(card);
  }

  document.getElementById('finish').onclick = () => {
    state.review = null;
    go('subjects');
  };
};

// Retry anything that failed or was captured offline. Runs on load and whenever
// connectivity returns. Notes are never dropped, only retried.
async function processPending() {
  if (!navigator.onLine) return;
  const all = await store.all('notes');
  const stuck = all.filter((n) => n.status === 'pending' || n.status === 'failed');
  if (!stuck.length) return;

  const subjects = await listSubjects();
  for (const n of stuck) {
    const subject = subjects.find((s) => s.id === n.subjectId);
    if (!subject) continue;
    try {
      const subs = await listSubcategories(n.subjectId);
      const result = await ai.processBand({
        subject, subcategories: subs,
        imageDataUrl: n.inkImage, typedText: n.typedText,
      });
      Object.assign(n, {
        transcript: result.transcript,
        summary: result.summary,
        // Never overwrite a correction the user made by hand.
        subcategoryIds: n.userCorrected ? n.subcategoryIds : result.subcategoryIds,
        proposedSubcategory: result.proposedSubcategory || null,
        status: 'processed', mock: !!result.mock, error: null,
      });
      await saveNote(n);
      // Only create actions on the retry that actually succeeds, so a note that
      // failed twice does not end up with duplicated to-dos.
      const existing = await store.where('actions', 'subjectId', n.subjectId);
      for (const item of result.actionItems || []) {
        if (existing.some((a) => a.noteId === n.id && a.text === item.text)) continue;
        await createAction({
          subjectId: n.subjectId, text: item.text,
          due: item.due || null, noteId: n.id,
        });
      }
    } catch {
      // Leave it queued. The next launch or reconnect tries again.
    }
  }
}

window.addEventListener('online', processPending);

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
  const usage = ai.settings.usage();
  const live = ai.isLive();

  app.innerHTML = '';
  app.appendChild(el(`
    <div class="screen">
      <header class="bar">
        <button class="btn ghost" id="back">Back</button>
        <h1>Settings</h1><span></span>
      </header>
      <div class="pad settings">

        <div class="status ${live ? 'on' : 'off'}" id="status">
          ${live
            ? 'Connected — notes are transcribed by Claude.'
            : 'No API key — running on the built-in mock. Notes save normally, but transcripts and summaries are placeholders.'}
        </div>

        <h3>Anthropic API key</h3>
        <p class="muted small">Get one at console.anthropic.com. You pay Anthropic
          directly for your own usage.</p>
        <div class="key-row">
          <input class="field" id="apiKey" type="password" placeholder="sk-ant-..."
                 autocomplete="off" spellcheck="false">
          <button class="btn ghost" id="reveal" type="button">Show</button>
        </div>
        <div class="modal-actions" style="justify-content:flex-start">
          <button class="btn primary" id="saveKey">Validate and save</button>
          <button class="btn ghost" id="removeKey">Remove key</button>
        </div>
        <div id="keyMsg" class="key-msg"></div>

        <p class="muted small warn-box">
          A key stored in the browser is fine for a personal prototype on your own
          device. It is <strong>not</strong> suitable for a shipped app — a released
          version keeps keys in the iOS Keychain or behind a server, never in
          browser storage.
        </p>

        <h3>Model</h3>
        <select class="field" id="model"></select>

        <h3>Usage this device</h3>
        <p class="muted small" id="usage">
          ${usage.calls} call${usage.calls === 1 ? '' : 's'} ·
          ${usage.in.toLocaleString()} input tokens ·
          ${usage.out.toLocaleString()} output tokens
        </p>
        <button class="btn ghost small" id="resetUsage">Reset counter</button>

        <h3>Other</h3>
        <button class="btn ghost" id="tutorial">Replay tutorial</button>
        <button class="btn ghost" id="export">Export all data</button>
        <button class="btn danger" id="clear">Clear all data</button>
      </div>
    </div>`));

  const keyInput = document.getElementById('apiKey');
  keyInput.value = ai.settings.key();

  const modelSel = document.getElementById('model');
  ai.models.forEach((m) => {
    const o = document.createElement('option');
    o.value = m.id; o.textContent = m.label;
    if (m.id === ai.settings.model()) o.selected = true;
    modelSel.appendChild(o);
  });
  modelSel.onchange = () => ai.settings.setModel(modelSel.value);

  document.getElementById('reveal').onclick = (e) => {
    const showing = keyInput.type === 'text';
    keyInput.type = showing ? 'password' : 'text';
    e.target.textContent = showing ? 'Show' : 'Hide';
  };

  const msg = document.getElementById('keyMsg');
  document.getElementById('saveKey').onclick = async (e) => {
    const k = keyInput.value.trim();
    if (!k) { msg.textContent = 'Enter a key first.'; msg.className = 'key-msg bad'; return; }
    e.target.disabled = true;
    msg.textContent = 'Checking…';
    msg.className = 'key-msg';
    const r = await ai.validateKey(k);
    e.target.disabled = false;
    if (r.ok) {
      msg.textContent = 'Key works. Transcription is live.';
      msg.className = 'key-msg good';
      setTimeout(() => go('settings'), 700);
    } else {
      msg.textContent = r.status === 401
        ? 'Rejected — that key is not valid.'
        : `Failed: ${r.error}`;
      msg.className = 'key-msg bad';
    }
  };

  document.getElementById('removeKey').onclick = () => {
    ai.settings.clearKey();
    go('settings');
  };
  document.getElementById('resetUsage').onclick = () => {
    ai.settings.resetUsage();
    go('settings');
  };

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
processPending();   // pick up anything left queued from a previous session
