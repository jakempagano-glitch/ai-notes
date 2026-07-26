// ai.js — the Claude client.
//
// Calls the Anthropic API directly from the browser using the user's own key.
// That requires the anthropic-dangerous-direct-browser-access header. The name is
// a warning, not a formality: a key in browser storage is fine for a personal
// prototype on your own device and NOT acceptable for a shipped app. Phase 2 moves
// it to the iOS Keychain; a public release needs a proxy so keys never sit on the
// device at all.

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

const MODELS = [
  { id: 'claude-sonnet-5', label: 'Sonnet 5 — balanced (recommended)' },
  { id: 'claude-opus-5', label: 'Opus 5 — most capable, slower and pricier' },
  { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5 — fastest and cheapest' },
];

const KEY_STORE = 'ai-notes-key';
const MODEL_STORE = 'ai-notes-model';
const USAGE_STORE = 'ai-notes-usage';

const Settings = {
  key: () => { try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; } },
  setKey: (k) => { try { localStorage.setItem(KEY_STORE, k.trim()); } catch {} },
  clearKey: () => { try { localStorage.removeItem(KEY_STORE); } catch {} },
  hasKey() { return !!this.key(); },
  model: () => {
    try { return localStorage.getItem(MODEL_STORE) || MODELS[0].id; }
    catch { return MODELS[0].id; }
  },
  setModel: (m) => { try { localStorage.setItem(MODEL_STORE, m); } catch {} },
  usage() {
    try { return JSON.parse(localStorage.getItem(USAGE_STORE) || '{"in":0,"out":0,"calls":0}'); }
    catch { return { in: 0, out: 0, calls: 0 }; }
  },
  addUsage(u) {
    const cur = this.usage();
    cur.in += u?.input_tokens || 0;
    cur.out += u?.output_tokens || 0;
    cur.calls += 1;
    try { localStorage.setItem(USAGE_STORE, JSON.stringify(cur)); } catch {}
  },
  resetUsage() { try { localStorage.removeItem(USAGE_STORE); } catch {} },
};

// ---- low level -------------------------------------------------------------

async function callClaude(content, { maxTokens = 2000, system } = {}) {
  const key = Settings.key();
  if (!key) throw new Error('NO_KEY');

  const body = {
    model: Settings.model(),
    max_tokens: maxTokens,
    messages: [{ role: 'user', content }],
  };
  if (system) body.system = system;

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': API_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch {}
    const err = new Error(detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const json = await res.json();
  Settings.addUsage(json.usage);
  return (json.content || [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('\n');
}

// Models sometimes wrap JSON in prose or code fences. Pull the object out.
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON found in response');
  return JSON.parse(candidate.slice(start, end + 1));
}

function dataUrlToBase64(dataUrl) {
  const i = dataUrl.indexOf(',');
  return i === -1 ? dataUrl : dataUrl.slice(i + 1);
}

// ---- prompts ---------------------------------------------------------------

const TRANSCRIPTION_RULES = `
TRANSCRIPTION RULES — follow exactly:
- Transcribe what is actually written. Never invent or complete content.
- Unreadable word: write [illegible]. Doubtful word: write [unclear: yourGuess?].
- A number you cannot read confidently: [unclear: 220k?]. Never guess silently.
- Strikethrough means the item is COMPLETED. Note it as completed, not as open.
- A change of ink colour usually marks a later review pass. The annotation is
  normally the operative version. Mention this rather than silently merging.
- Preserve implied structure: lists stay lists, headings stay headings.
- Render arrows as ->. Note boxed or circled items as [boxed].
- The image may include a small overlap of content from an adjacent section.
  Transcribe ONLY the content belonging to this section; ignore partial lines
  bleeding in at the very top or bottom.
- If the page is blank or has no readable content, set transcript to "" and say so
  in the summary.`.trim();

function bandSystemPrompt(subject, subcategories) {
  const list = subcategories.length
    ? subcategories.map((s) => `- ${s.name} (id: ${s.id})`).join('\n')
    : '(none defined yet)';

  return `
You organize handwritten and typed notes for a note-taking app.

The user has already decided this note belongs to the subject "${subject.name}".
Do not question or change that.

Existing subcategories for this subject:
${list}

${TRANSCRIPTION_RULES}

CLASSIFICATION RULES:
- Tag the note with EVERY existing subcategory it is genuinely relevant to. A note
  covering two topics belongs in both. Redundancy is preferred over losing content.
- STRONG BIAS TOWARD ROLLING UP. Only propose a new subcategory when the content is
  ORTHOGONAL to every existing one — never merely because it is new. A note about a
  Q3 board meeting belongs in an existing "Board Meetings" bucket, with "Q3"
  captured in the summary. Subcategories must stay few and high level, or the
  structure degrades into the mess this app exists to prevent.
- If nothing fits and the content is genuinely orthogonal, set proposedSubcategory
  to a short high-level name. Otherwise set it to null.

SUMMARY RULES:
- A few sentences capturing what this note actually says, including specifics like
  figures, dates and names.
- Make implicit context explicit (expand abbreviations, resolve relative dates where
  the note makes them clear), but never present an inference as something written.
- Keep it proportionate: a three-line note gets a one-line summary.

ACTION ITEM RULES:
- Extract things the writer actually has to DO. A commitment, task, or follow-up.
- Distinguish an action from a fact. "Send the lender the package by Friday" is an
  action. "The reforecast is due Friday" is a fact, not an action.
- An item struck through is already DONE. Do not extract it as an open action.
- Write each item as a short imperative starting with a verb: "Chase the GC for the
  roof bid", not "GC bid outstanding".
- If a due date is written or clearly implied, include it as YYYY-MM-DD. Today is
  ${new Date().toISOString().slice(0, 10)}; resolve relative dates like "Friday" or
  "end of month" against that. If there is no date, use null.
- Do not invent actions. A note with nothing to do returns an empty array.
- Do not pad the list. Two real actions beat six vague ones.
- Set priority ONLY when the note actually signals urgency — "urgent", "ASAP",
  "critical", underlining, exclamation marks, or a hard imminent deadline. Use
  "high", "medium" or "low". When there is no such signal use "none". Do not
  invent urgency; the user sets priority themselves and a wrong guess is worse
  than no guess.

Respond with ONLY a JSON object, no prose:
{
  "transcript": "verbatim text with uncertainty markers",
  "summary": "a few sentences",
  "subcategoryIds": ["id", ...],
  "proposedSubcategory": null,
  "actionItems": [
    { "text": "Chase the GC for the roof bid", "due": "2026-08-01", "priority": "none" }
  ]
}`.trim();
}

// ---- public API ------------------------------------------------------------

async function realProcessBand({ subject, subcategories, imageDataUrl, typedText }) {
  const content = [];

  if (imageDataUrl) {
    content.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/png',
        data: dataUrlToBase64(imageDataUrl),
      },
    });
  }

  let instruction = 'Transcribe and classify this note section.';
  if (typedText && typedText.trim()) {
    // Typed text is exact. Do not make the model read it back out of pixels.
    instruction += `\n\nThe user also typed the following text in this section. `
      + `Treat it as exact — do not re-transcribe it from the image:\n\n"""\n`
      + `${typedText.trim()}\n"""`;
  }
  content.push({ type: 'text', text: instruction });

  const system = bandSystemPrompt(subject, subcategories);

  let raw;
  try {
    raw = await callClaude(content, { system, maxTokens: 2000 });
  } catch (e) {
    throw e;                      // caller decides; the note is never discarded
  }

  let parsed;
  try {
    parsed = extractJson(raw);
  } catch {
    // One retry, asking plainly for the object again.
    const retry = await callClaude(
      [...content, { type: 'text', text: 'Respond with ONLY the JSON object.' }],
      { system, maxTokens: 2000 }
    );
    parsed = extractJson(retry);  // if this throws, the caller marks it failed
  }

  const validIds = new Set(subcategories.map((s) => s.id));
  return {
    transcript: String(parsed.transcript ?? ''),
    summary: String(parsed.summary ?? ''),
    subcategoryIds: (parsed.subcategoryIds || []).filter((id) => validIds.has(id)),
    proposedSubcategory: parsed.proposedSubcategory || null,
    actionItems: (parsed.actionItems || [])
      .filter((a) => a && String(a.text || '').trim())
      .map((a) => ({
        text: String(a.text).trim(),
        // Reject anything unparseable rather than storing a bogus date.
        due: a.due && !isNaN(Date.parse(a.due)) ? Date.parse(a.due) : null,
        priority: ['high', 'medium', 'low'].includes(a.priority) ? a.priority : 'none',
      })),
    mock: false,
  };
}

async function realProposeSubcategories(name) {
  const system = `
You help set up a note-taking app. The user just created a subject called
"${name}". Propose 4 to 6 subcategories for it.

RULES:
- HIGH LEVEL ONLY. Broad buckets that stay useful for years, not specific topics.
  For a hotel: Operations, Capital Expenditures, Cash Flows, To Dos, Board Meetings.
  For a university course: Lectures, Readings, Assignments, Exam Prep, Questions.
  For recipes: Mains, Baking, To Try, Shopping, Notes.
- Never propose something time-bound or one-off ("Q3 Review", "Tuesday meeting").
- Two to four words each.

Respond with ONLY a JSON array of strings.`.trim();

  const raw = await callClaude([{ type: 'text', text: `Subject: ${name}` }],
    { system, maxTokens: 300 });

  try {
    const m = raw.match(/\[[\s\S]*\]/);
    const arr = JSON.parse(m ? m[0] : raw);
    return Array.isArray(arr) ? arr.map(String).slice(0, 8) : [];
  } catch {
    return mockAI.proposeSubcategories(name);   // never block subject creation
  }
}

// Live dispatcher: real when a key is set, mock otherwise, decided per call so
// adding a key takes effect immediately without a reload.
const ai = {
  isLive: () => !!Settings.key(),
  models: MODELS,
  settings: Settings,

  async processBand(args) {
    if (!Settings.key()) return mockAI.processBand(args);
    return realProcessBand(args);
  },

  async proposeSubcategories(name) {
    if (!Settings.key()) return mockAI.proposeSubcategories(name);
    try { return await realProposeSubcategories(name); }
    catch { return mockAI.proposeSubcategories(name); }
  },

  async validateKey(key) {
    const prev = Settings.key();
    Settings.setKey(key);
    try {
      await callClaude([{ type: 'text', text: 'Reply with the single word: ok' }],
        { maxTokens: 10 });
      return { ok: true };
    } catch (e) {
      Settings.setKey(prev);                 // do not persist a bad key
      return { ok: false, error: e.message, status: e.status };
    }
  },
};
