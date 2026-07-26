// mockai.js — deterministic stand-in for the Claude call.
// Exists so tasks 1-5 can be tested end to end without spending a token.
// Same shape as the real client in ai.js, so swapping is a one-line change.

async function processBand({ subject, subcategories, typedText }) {
  await new Promise((r) => setTimeout(r, 550)); // pretend latency

  const source = (typedText || '').trim();
  const transcript = source
    ? source
    : '[mock transcription — ink not sent to any API in this build]\n' +
      'This placeholder stands in for the handwriting on this band so the ' +
      'capture, slicing and filing flow can be exercised offline.';

  // Deterministic tagging: hash the subject + band text onto existing buckets.
  const pool = subcategories.length ? subcategories : [];
  const picked = [];
  if (pool.length) {
    const h = [...(subject.name + transcript)]
      .reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    picked.push(pool[h % pool.length].id);
    if (pool.length > 1 && h % 3 === 0) {
      picked.push(pool[(h + 1) % pool.length].id);
    }
  }

  return {
    transcript,
    summary: source
      ? source.split(/\s+/).slice(0, 24).join(' ') + (source.split(/\s+/).length > 24 ? '…' : '')
      : 'Mock summary for this band. Real summaries arrive with the Claude client.',
    subcategoryIds: picked,
    proposedSubcategory: null,
    mock: true,
  };
}

// Mock of the "propose subcategories for a new subject" call.
async function proposeSubcategories(name) {
  await new Promise((r) => setTimeout(r, 350));
  const n = name.toLowerCase();
  if (/hotel|property|real estate|portfolio|asset/.test(n)) {
    return ['Operations', 'Capital Expenditures', 'Cash Flows', 'To Dos', 'Board Meetings'];
  }
  if (/product|app|software|eng/.test(n)) {
    return ['Roadmap', 'Bugs', 'Research', 'To Dos', 'Meetings'];
  }
  return ['Overview', 'Decisions', 'To Dos', 'Research', 'Meetings'];
}

// classic-script namespace so app.js can call ai.*
const ai = { processBand, proposeSubcategories };
