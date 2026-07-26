// canvas.js — ink capture. Palm rejection is scoped to THIS layer only.
// Chips and markers live above the canvas and must never use this policy.

class InkCanvas {
  constructor(hostEl, { pageHeight = 1400 } = {}) {
    this.host = hostEl;
    this.dpr = Math.max(2, window.devicePixelRatio || 1); // 2x min, legible to the AI
    this.strokes = [];
    this.current = null;
    this.mode = 'pen';           // 'pen' | 'eraser'
    this.color = '#12203a';
    this.weight = 1;             // nib size multiplier
    this.eraserSize = 24;
    this.pencilSeen = false;     // adaptive palm rejection
    this.height = pageHeight;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ink';
    this.ctx = this.canvas.getContext('2d');
    this.host.appendChild(this.canvas);

    this.resize();
    this._bind();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.host.clientWidth;
    this.cssWidth = w;
    this.cssHeight = this.height;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = this.height + 'px';
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.redraw();
  }

  grow(extra = 900) {
    this.height += extra;
    this.resize();
  }

  // Returns true if this pointer event should draw.
  _accepts(e) {
    if (e.pointerType === 'pen') {
      this.pencilSeen = true;
      return true;
    }
    if (e.pointerType === 'touch') {
      // Before any Pencil use, finger drawing is allowed. After, it's a palm.
      return !this.pencilSeen;
    }
    return true; // mouse / trackpad
  }

  _pt(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - r.left,
      y: e.clientY - r.top,
      p: e.pressure && e.pressure > 0 ? e.pressure : 0.5,
    };
  }

  _bind() {
    const down = (e) => {
      if (!this._accepts(e)) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.current = {
        id: 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        mode: this.mode, color: this.color,
        weight: this.weight, eraserSize: this.eraserSize,
        pts: [this._pt(e)],
      };
      e.preventDefault();
    };

    const move = (e) => {
      if (!this.current) return;
      if (!this._accepts(e)) return;
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events) this.current.pts.push(this._pt(ev));
      this._drawStroke(this.current, true);
      e.preventDefault();
    };

    const up = (e) => {
      if (!this.current) return;
      this.strokes.push(this.current);
      this.current = null;
      this.redraw();
      // grow the page when writing approaches the bottom
      const last = this.strokes[this.strokes.length - 1];
      const maxY = Math.max(...last.pts.map((p) => p.y));
      if (maxY > this.height - 260) this.grow();
      e.preventDefault();
    };

    this.canvas.addEventListener('pointerdown', down);
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
    this.canvas.addEventListener('touchstart', (e) => {
      if (this.pencilSeen) e.preventDefault();
    }, { passive: false });
  }

  _drawStroke(stroke, incremental = false) {
    const ctx = this.ctx;
    const pts = stroke.pts;
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (stroke.mode === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
    }
    const w = stroke.weight || 1;
    const start = incremental ? Math.max(1, pts.length - 3) : 1;
    for (let i = start; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      // Pressure still modulates the nib, but the chosen weight sets the range.
      const width = stroke.mode === 'eraser'
        ? (stroke.eraserSize || 24)
        : (0.7 + b.p * 2.4) * w;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  redraw() {
    this.ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    for (const s of this.strokes) this._drawStroke(s);
    if (this.current) this._drawStroke(this.current);
  }

  undo() { this.strokes.pop(); this.redraw(); }
  clear() { this.strokes = []; this.redraw(); }
  get isEmpty() { return this.strokes.length === 0; }

  setMode(m) { this.mode = m; }
  setColor(c) { this.color = c; this.mode = 'pen'; }
  setWeight(w) { this.weight = w; }

  // Flatten ink onto a paper-coloured background for export.
  // `overlayDraw` lets the text layer paint typed blocks into the same image.
  toImageCanvas(overlayDraw) {
    const out = document.createElement('canvas');
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const c = out.getContext('2d');
    c.fillStyle = '#fdf9e3';
    c.fillRect(0, 0, out.width, out.height);
    c.drawImage(this.canvas, 0, 0);
    if (typeof overlayDraw === 'function') overlayDraw(c, this.cssWidth, this.dpr);
    return out;
  }
}
