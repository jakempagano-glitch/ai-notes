// textblocks.js — typed text lives ON the page, positioned, so it belongs to a band
// exactly like ink does. A textarea parked below the page has no y-position and
// therefore cannot be split by a subject marker; that was the bug this replaces.

class TextLayer {
  constructor(layerEl, { onChange } = {}) {
    this.el = layerEl;
    this.blocks = [];            // { id, y, text }
    this.active = false;         // keyboard tool on?
    this.onChange = onChange || (() => {});
  }

  setActive(on) {
    this.active = on;
    this.el.classList.toggle('text-active', on);
  }

  addAt(y, focus = true) {
    const b = {
      id: 'tb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      y: Math.max(0, Math.round(y)),
      text: '',
    };
    this.blocks.push(b);
    this.blocks.sort((a, c) => a.y - c.y);
    this.render();
    this.onChange(this.blocks);
    if (focus) {
      const node = this.el.querySelector(`[data-tb="${b.id}"] textarea`);
      if (node) node.focus();
    }
    return b;
  }

  remove(id) {
    this.blocks = this.blocks.filter((b) => b.id !== id);
    this.render();
    this.onChange(this.blocks);
  }

  render() {
    // Preserve focus across re-renders so typing is not interrupted.
    const activeId = document.activeElement?.closest?.('[data-tb]')?.dataset.tb;
    const caret = document.activeElement?.selectionStart;

    this.el.innerHTML = '';
    for (const b of this.blocks) {
      const wrap = document.createElement('div');
      wrap.className = 'textblock';
      wrap.dataset.tb = b.id;
      wrap.style.top = b.y + 'px';
      wrap.innerHTML = `
        <textarea rows="1" placeholder="Type here…"></textarea>
        <button class="tb-x" aria-label="Delete text">×</button>
        <span class="tb-grip" title="Drag to move">⠿</span>`;

      const ta = wrap.querySelector('textarea');
      ta.value = b.text;
      const autosize = () => {
        ta.style.height = 'auto';
        ta.style.height = ta.scrollHeight + 'px';
      };
      ta.addEventListener('input', () => {
        b.text = ta.value;
        autosize();
        this.onChange(this.blocks);
      });
      // Delete an empty block on backspace so stray taps clean themselves up.
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && ta.value === '') {
          e.preventDefault();
          this.remove(b.id);
        }
      });
      requestAnimationFrame(autosize);

      wrap.querySelector('.tb-x').addEventListener('click', () => this.remove(b.id));
      this._makeDraggable(wrap.querySelector('.tb-grip'), b, wrap);
      this.el.appendChild(wrap);
    }

    if (activeId) {
      const ta = this.el.querySelector(`[data-tb="${activeId}"] textarea`);
      if (ta) {
        ta.focus();
        if (caret != null) { try { ta.setSelectionRange(caret, caret); } catch {} }
      }
    }
  }

  // Move a block so it can be repositioned relative to a subject marker.
  _makeDraggable(grip, block, wrap) {
    let dragging = false;
    grip.addEventListener('pointerdown', (e) => {
      dragging = true;
      grip.setPointerCapture(e.pointerId);
      wrap.classList.add('dragging');
      e.preventDefault(); e.stopPropagation();
    });
    grip.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const r = this.el.getBoundingClientRect();
      block.y = Math.max(0, Math.round(e.clientY - r.top));
      wrap.style.top = block.y + 'px';
      e.preventDefault(); e.stopPropagation();
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove('dragging');
      this.blocks.sort((a, c) => a.y - c.y);
      this.onChange(this.blocks);
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  }

  get isEmpty() {
    return this.blocks.every((b) => !b.text.trim());
  }

  // Draw the typed text into the exported page image so the visual record is
  // complete. The AI also receives the text directly, which is more accurate
  // than asking it to read rendered text back out of a picture.
  drawInto(ctx, cssWidth, dpr) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#12203a';
    ctx.font = '17px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textBaseline = 'top';
    const maxW = cssWidth - 56;
    for (const b of this.blocks) {
      if (!b.text.trim()) continue;
      let y = b.y + 4;
      for (const para of b.text.split('\n')) {
        let line = '';
        for (const word of para.split(' ')) {
          const test = line ? line + ' ' + word : word;
          if (ctx.measureText(test).width > maxW && line) {
            ctx.fillText(line, 28, y);
            y += 23;
            line = word;
          } else {
            line = test;
          }
        }
        ctx.fillText(line, 28, y);
        y += 23;
      }
    }
    ctx.restore();
  }
}
