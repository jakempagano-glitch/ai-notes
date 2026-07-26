// markers.js — subject chips + section markers.
// Markers live in an overlay ABOVE the canvas and accept pencil AND finger equally.
// Positions are stored in DOCUMENT coordinates so scrolling never moves them.

class MarkerLayer {
  constructor(overlayEl, { onChange } = {}) {
    this.el = overlayEl;
    this.markers = [];              // { id, subjectId, subjectName, y }
    this.onChange = onChange || (() => {});
    this._listeners = [];           // torn down on every re-render
  }

  detach() {
    this._listeners.forEach((off) => off());
    this._listeners = [];
  }

  add(subject, y) {
    const m = {
      id: 'mk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      subjectId: subject.id,
      subjectName: subject.name,
      y: Math.max(0, Math.round(y)),
    };
    this.markers.push(m);
    this.markers.sort((a, b) => a.y - b.y);
    this.render();
    this.onChange(this.markers);
    return m;
  }

  remove(id) {
    this.markers = this.markers.filter((m) => m.id !== id);
    this.render();
    this.onChange(this.markers);
  }

  move(id, y) {
    const m = this.markers.find((x) => x.id === id);
    if (!m) return;
    m.y = Math.max(0, Math.round(y));
    this.markers.sort((a, b) => a.y - b.y);
    this.render();
    this.onChange(this.markers);
  }

  render() {
    this.detach();
    this.el.innerHTML = '';
    for (const m of this.markers) {
      const div = document.createElement('div');
      div.className = 'marker';
      div.style.top = m.y + 'px';
      div.innerHTML = `
        <div class="marker-line"></div>
        <div class="marker-chip" data-id="${m.id}">
          <span class="marker-grip">⠿</span>
          <span class="marker-name"></span>
          <button class="marker-x" aria-label="Remove">×</button>
        </div>`;
      div.querySelector('.marker-name').textContent = m.subjectName;
      div.querySelector('.marker-x').addEventListener('click', (e) => {
        e.stopPropagation();
        this.remove(m.id);
      });
      this._makeDraggable(div.querySelector('.marker-chip'), m, div);
      this.el.appendChild(div);
    }
  }

  // Pencil and finger are both first-class here. No palm rejection on controls.
  //
  // During the drag we move the DOM node directly and do NOT re-render. Calling
  // move() on every pointermove would rebuild the whole layer and destroy the
  // element mid-gesture, which strands the drag after the first pixel. The
  // re-render happens once, on release.
  _makeDraggable(handle, marker, wrap) {
    let dragging = false;

    handle.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('marker-x')) return;
      dragging = true;
      handle.classList.add('dragging');
      e.preventDefault();
      e.stopPropagation();
    });

    const onMove = (e) => {
      if (!dragging) return;
      const rect = this.el.getBoundingClientRect();
      marker.y = Math.max(0, Math.round(e.clientY - rect.top));
      wrap.style.top = marker.y + 'px';   // cheap, no rebuild
      e.preventDefault();
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('dragging');
      this.markers.sort((a, b) => a.y - b.y);
      this.render();                      // rebuild once, at the end
      this.onChange(this.markers);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    this._listeners.push(() => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    });
  }
}

// ---- drag ghost -----------------------------------------------------------
// ONE reusable ghost for the whole app, hidden rather than destroyed.
// Previously each drag created its own element on document.body and relied on a
// listener attached to the chip button to remove it. Re-rendering the chip row
// mid-gesture destroyed that button, the listener died with it, and the ghost was
// orphaned on the page forever — surviving navigation, because it lives on body
// rather than inside the screen container the router replaces.

let _ghostEl = null;

function ghost() {
  if (!_ghostEl || !_ghostEl.isConnected) {
    _ghostEl = document.createElement('div');
    _ghostEl.className = 'chip-ghost';
    _ghostEl.id = 'chip-ghost';
    _ghostEl.style.display = 'none';
    document.body.appendChild(_ghostEl);
  }
  return _ghostEl;
}

function showGhost(text, x, y) {
  const g = ghost();
  g.textContent = text;
  g.style.left = x + 'px';
  g.style.top = y + 'px';
  g.style.display = '';
}

function hideGhost() {
  if (_ghostEl) _ghostEl.style.display = 'none';
}

// Belt and braces: whatever happens to the element that started the drag, these
// always fire, so the ghost cannot outlive the gesture.
window.addEventListener('pointerup', hideGhost, true);
window.addEventListener('pointercancel', hideGhost, true);
window.addEventListener('blur', hideGhost);
window.addEventListener('hashchange', hideGhost);

// Chip row: tap to select the page subject, drag onto the page to place a marker,
// or tap-to-place (tap chip, then tap the page) as an equivalent gesture.
class ChipRow {
  constructor(el, {
    getSubjects, onSelect, onPlace, onNewSubject, getDropTarget,
  }) {
    this.el = el;
    this.getSubjects = getSubjects;
    this.onSelect = onSelect;
    this.onPlace = onPlace;
    this.onNewSubject = onNewSubject;
    this.getDropTarget = getDropTarget;
    this.selectedId = null;
    this.armed = null;             // chip armed for tap-to-place
    this._listeners = [];          // window listeners to tear down on re-render
  }

  setSelected(id) { this.selectedId = id; this.render(); }
  disarm() { this.armed = null; this.render(); }

  // Every render rebuilds the chips, so the window listeners from the previous
  // set must go. Without this they accumulate on every render and each drag
  // fires N times.
  detach() {
    this._listeners.forEach((off) => off());
    this._listeners = [];
    hideGhost();
  }

  async render() {
    const subjects = await this.getSubjects();
    this.detach();
    this.el.innerHTML = '';
    for (const s of subjects) {
      const b = document.createElement('button');
      b.className = 'chip';
      if (s.id === this.selectedId) b.classList.add('selected');
      if (this.armed === s.id) b.classList.add('armed');
      b.textContent = s.name;
      this._wireChip(b, s);
      this.el.appendChild(b);
    }
    const add = document.createElement('button');
    add.className = 'chip chip-add';
    add.textContent = '+ New subject';
    add.addEventListener('click', () => this.onNewSubject());
    this.el.appendChild(add);
  }

  _wireChip(btn, subject) {
    let startY = 0, startX = 0, dragging = false, active = false;

    btn.addEventListener('pointerdown', (e) => {
      startY = e.clientY; startX = e.clientX;
      dragging = false; active = true;
      // Deliberately NOT calling setPointerCapture. Capture is bound to this
      // element, and a re-render replaces it, silently killing the gesture.
      // Tracking on window survives that.
    });

    const onMove = (e) => {
      if (!active) return;
      const moved = Math.abs(e.clientY - startY) > 12 || Math.abs(e.clientX - startX) > 12;
      if (!dragging && moved) dragging = true;
      if (dragging) showGhost(subject.name, e.clientX, e.clientY);
    };

    const onUp = (e) => {
      if (!active) return;
      active = false;
      hideGhost();

      if (dragging) {
        dragging = false;
        const target = this.getDropTarget();
        if (target) {
          const r = target.getBoundingClientRect();
          if (e.clientY >= r.top && e.clientY <= r.bottom) {
            this.onPlace(subject, e.clientY - r.top);
          }
        }
        return;
      }

      // A plain tap selects; tapping an already-selected chip arms tap-to-place.
      if (this.selectedId === subject.id && this.armed !== subject.id) {
        this.armed = subject.id;
        // Defer: re-rendering inside a pointer handler destroys the element the
        // browser is still dispatching events to.
        setTimeout(() => this.render(), 0);
      } else {
        this.armed = null;
        this.onSelect(subject);
      }
    };

    // Window-level so a lost or re-rendered button cannot strand the gesture.
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', () => {
      active = false; dragging = false; hideGhost();
    });

    this._listeners.push(() => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    });
  }
}
