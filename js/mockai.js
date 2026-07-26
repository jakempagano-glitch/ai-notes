// mockai.js — deterministic stand-in for the Claude call.
// Still used when no API key is set, so the app is fully usable (and demoable)
// without spending anything. ai.js decides which implementation is live.

async function mockProcessBand({ subject, subcategories, typedText }) {
  await new Promise((r) => setTimeout(r, 550)); // pretend latency

  const source = (typedText || '').trim();
  const transcript = source
    ? source
    : '[mock transcription — no API key set, so the handwriting was not sent anywhere]\n'
      + 'Add your Anthropic API key in Settings to get real transcription.';

  const pool = subcategories.length ? subcategories : [];
  const picked = [];
  if (pool.length) {
    const h = [...(subject.name + transcript)]
      .reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    picked.push(pool[h % pool.length].id);
    if (pool.length > 1 && h % 3 === 0) picked.push(pool[(h + 1) % pool.length].id);
  }

  return {
    transcript,
    summary: source
      ? source.split(/\s+/).slice(0, 24).join(' ')
        + (source.split(/\s+/).length > 24 ? '…' : '')
      : 'Mock summary. Add an API key in Settings for real summaries.',
    subcategoryIds: picked,
    proposedSubcategory: null,
    actionItems: source
      ? source.split('\n')
          .filter((l) => /^\s*(todo|to do|action|follow up|f\/u)\b/i.test(l))
          .map((l) => ({ text: l.replace(/^\s*\W*\w+[:\-]?\s*/, '').trim(), due: null }))
          .filter((a) => a.text)
      : [],
    mock: true,
  };
}

async function mockProposeSubcategories(name) {
  await new Promise((r) => setTimeout(r, 350));
  const n = name.toLowerCase();
  if (/hotel|property|real estate|portfolio|asset/.test(n)) {
    return ['Operations', 'Capital Expenditures', 'Cash Flows', 'To Dos', 'Board Meetings'];
  }
  if (/product|app|software|eng/.test(n)) {
    return ['Roadmap', 'Bugs', 'Research', 'To Dos', 'Meetings'];
  }
  if (/recipe|cook|food/.test(n)) {
    return ['Mains', 'Baking', 'To Try', 'Shopping', 'Notes'];
  }
  if (/class|course|101|school|study/.test(n)) {
    return ['Lectures', 'Readings', 'Assignments', 'Exam Prep', 'Questions'];
  }
  return ['Overview', 'Decisions', 'To Dos', 'Research', 'Meetings'];
}

const mockAI = {
  processBand: mockProcessBand,
  proposeSubcategories: mockProposeSubcategories,
};
