// tour.js — first-run coach marks.
//
// Deliberately contextual rather than a slideshow: each step is bound to the screen
// where the user would actually perform the action, and the tour pauses when the
// next step lives on a different screen. Explaining the chip drag on a page with no
// chips visible teaches nothing.

const TOUR_KEY = 'ai-notes-tour-v1';

const STEPS = [
  {
    screen: 'subjects',
    target: null,                       // centred, no spotlight
    title: 'Your notes, organized for you',
    body: 'Write however you like — handwriting or keyboard. When you finish, the AI '
        + 'reads the page, summarizes it, and files it. You never make folders.',
    next: 'Show me',
  },
  {
    screen: 'subjects',
    target: '#newNote',
    title: 'Start here',
    body: 'New Note opens a blank page straight away. Nothing to set up first — you '
        + 'can start writing the moment it opens.',
    next: 'Open a note',
    onNext: () => { location.hash = 'note'; },
  },
  {
    screen: 'note',
    target: '.chiprow',
    title: 'Subjects live up here',
    body: 'A subject is any area of your life — a class like Chemistry 101, a client, '
        + 'a project, recipes, a shopping list, house renovation. Broad, not specific: '
        + '"Recipes", not "banana bread".\n\n'
        + 'Tap one whenever it suits you. You do not have to choose before you write.',
  },
  {
    screen: 'note',
    target: '.chiprow',
    title: 'Changed topic mid-page?',
    body: 'Drag a subject chip down onto the page, at the point where the new topic '
        + 'starts. The page splits there and each part is filed separately.\n\n'
        + 'Works with the Pencil or a finger, and you can do it as many times as you '
        + 'like on one page.',
  },
  {
    screen: 'note',
    target: '.tools',
    title: 'Pen, eraser, keyboard',
    body: 'Pick a colour and thickness while drawing. In keyboard mode, tap anywhere '
        + 'on the page to drop a text block right there — typed notes sit on the page '
        + 'like handwriting, so they split at your subject markers too.',
  },
  {
    screen: 'note',
    target: '#done',
    title: 'Done does the work',
    body: 'Done hands the page to the AI. It transcribes your handwriting, writes a '
        + 'short summary, and files the note under the right subcategories.\n\n'
        + 'It stays greyed out until you have picked a subject — every note needs a home.',
    next: 'Got it',
  },
];

const Tour = {
  isDone() {
    try { return localStorage.getItem(TOUR_KEY) === 'done'; } catch { return false; }
  },
  step() {
    try { return parseInt(localStorage.getItem(TOUR_KEY + ':step') || '0', 10) || 0; }
    catch { return 0; }
  },
  setStep(n) {
    try { localStorage.setItem(TOUR_KEY + ':step', String(n)); } catch {}
  },
  finish() {
    try {
      localStorage.setItem(TOUR_KEY, 'done');
      localStorage.removeItem(TOUR_KEY + ':step');
    } catch {}
    this._teardown();
  },
  restart() {
    try {
      localStorage.removeItem(TOUR_KEY);
      localStorage.setItem(TOUR_KEY + ':step', '0');
    } catch {}
    location.hash = 'subjects';
    setTimeout(() => this.maybeStart('subjects'), 60);
  },

  // Called after a screen renders. Shows the current step only if it belongs here.
  maybeStart(screen) {
    this._teardown();
    if (this.isDone()) return;
    const i = this.step();
    const s = STEPS[i];
    if (!s) return this.finish();
    if (s.screen !== screen) return;         // wait until the user gets there
    // Let the screen finish painting so target rects are correct.
    requestAnimationFrame(() => requestAnimationFrame(() => this._show(i)));
  },

  _teardown() {
    document.querySelectorAll('.tour-back,.tour-hole,.tour-tip').forEach((n) => n.remove());
    window.removeEventListener('resize', this._onResize);
  },

  _show(i) {
    const s = STEPS[i];
    if (!s) return this.finish();

    const back = document.createElement('div');
    back.className = 'tour-back';
    document.body.appendChild(back);

    let rect = null;
    if (s.target) {
      const t = document.querySelector(s.target);
      if (t) rect = t.getBoundingClientRect();
    }

    if (rect) {
      const hole = document.createElement('div');
      hole.className = 'tour-hole';
      const pad = 6;
      hole.style.left = (rect.left - pad) + 'px';
      hole.style.top = (rect.top - pad) + 'px';
      hole.style.width = (rect.width + pad * 2) + 'px';
      hole.style.height = (rect.height + pad * 2) + 'px';
      document.body.appendChild(hole);
    } else {
      back.classList.add('tour-back-dim');
    }

    const tip = document.createElement('div');
    tip.className = 'tour-tip';
    tip.innerHTML = `
      <div class="tour-count">${i + 1} of ${STEPS.length}</div>
      <h3></h3>
      <p></p>
      <div class="tour-actions">
        <button class="btn ghost small" data-skip>Skip tutorial</button>
        <button class="btn primary small" data-next></button>
      </div>`;
    tip.querySelector('h3').textContent = s.title;
    tip.querySelector('p').textContent = s.body;   // textContent: no HTML injection
    tip.querySelector('[data-next]').textContent = s.next || 'Next';
    document.body.appendChild(tip);

    // Place near the target if there is room, otherwise centre it.
    const tr = tip.getBoundingClientRect();
    if (rect) {
      const below = rect.bottom + 14;
      const fitsBelow = below + tr.height < window.innerHeight - 12;
      tip.style.top = fitsBelow
        ? below + 'px'
        : Math.max(12, rect.top - tr.height - 14) + 'px';
      const left = rect.left + rect.width / 2 - tr.width / 2;
      tip.style.left = Math.min(
        Math.max(12, left), window.innerWidth - tr.width - 12
      ) + 'px';
    } else {
      tip.style.top = (window.innerHeight / 2 - tr.height / 2) + 'px';
      tip.style.left = (window.innerWidth / 2 - tr.width / 2) + 'px';
    }

    tip.querySelector('[data-skip]').onclick = () => this.finish();
    tip.querySelector('[data-next]').onclick = () => {
      const nextIndex = i + 1;
      this.setStep(nextIndex);
      this._teardown();
      if (nextIndex >= STEPS.length) return this.finish();
      if (s.onNext) return s.onNext();        // navigation continues the tour
      if (STEPS[nextIndex].screen === s.screen) this._show(nextIndex);
      // else: pause and wait for the user to reach that screen
    };

    // Reposition rather than misplace if the viewport changes mid-step.
    this._onResize = () => { this._teardown(); this._show(i); };
    window.addEventListener('resize', this._onResize);
  },
};
