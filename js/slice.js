// slice.js — turn a page + declared markers into bands. No DOM queries, no API calls.
// The AI never detects boundaries; the user declared them.

const OVERLAP_PX = 48; // context margin so a cut sentence stays legible

// markers: [{ subjectId, subjectName, y }] in CSS px, document coords
// pageSubject: the subject selected via the chip row; owns the top band
function computeBands(markers, pageHeight, pageSubject) {
  const sorted = [...markers].sort((a, b) => a.y - b.y);
  const bands = [];

  const firstCut = sorted.length ? sorted[0].y : pageHeight;
  if (pageSubject && firstCut > 0) {
    bands.push({
      subjectId: pageSubject.id,
      subjectName: pageSubject.name,
      yStart: 0,
      yEnd: firstCut,
    });
  }

  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i];
    const next = i + 1 < sorted.length ? sorted[i + 1].y : pageHeight;
    if (next - m.y < 8) continue; // degenerate band
    bands.push({
      subjectId: m.subjectId,
      subjectName: m.subjectName,
      yStart: m.y,
      yEnd: next,
    });
  }

  // A -> B -> A stays three bands. Adjacent same-subject bands are NOT merged:
  // they happened at different moments and merging blurs the timeline.
  return bands;
}

// Assign typed text blocks to the band that contains them.
// Typed text is passed to the AI as real text, not read back out of an image.
function partitionText(blocks, bands) {
  return bands.map((b) => ({
    ...b,
    typedText: (blocks || [])
      .filter((t) => t.y >= b.yStart && t.y < b.yEnd && t.text.trim())
      .sort((a, c) => a.y - c.y)
      .map((t) => t.text.trim())
      .join('\n\n'),
  }));
}

// Slice with an overlap margin. Returns { dataUrl, rect } per band.
function sliceCanvas(sourceCanvas, bands, dpr, overlap = OVERLAP_PX) {
  const out = [];
  for (const b of bands) {
    const yStart = Math.max(0, b.yStart - overlap);
    const yEnd = Math.min(sourceCanvas.height / dpr, b.yEnd + overlap);
    const h = Math.max(1, Math.round((yEnd - yStart) * dpr));
    const w = sourceCanvas.width;

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fdf9e3';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(
      sourceCanvas,
      0, Math.round(yStart * dpr), w, h,
      0, 0, w, h
    );

    out.push({
      ...b,
      overlapTop: b.yStart - yStart,
      overlapBottom: yEnd - b.yEnd,
      dataUrl: c.toDataURL('image/png'),
    });
  }
  return out;
}
