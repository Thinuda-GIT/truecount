'use strict';
// An AI put a label on every row. A person checks a random sample. What are the true shares?
//
// The AI's labels split the rows into groups. Inside each group we know exactly how many rows there are, and the
// checks say what those rows really are. So: true share = sum over groups of (size of group) x (share found in it).
// This is a stratified estimate. It is fair no matter how bad the AI is. A bad AI only makes the range wider.

const sum = a => a.reduce((s, v) => s + v, 0);
const Z = 1.959964; // 95%

function random(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(a, next) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// --- The numbers ----------------------------------------------------------------------------

function wilson(p, n, z = Z) {
  if (!Number.isFinite(n)) return [p, p];
  const d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Range for a weighted sum of shares: stratified Wilson interval (Yan and Su, 2010). */
function range(weights, shares, sizes) {
  const v = shares.map((p, k) => p * (1 - p) / sizes[k]);
  let top = Math.sqrt(sum(weights.map((w, k) => w * w * v[k]))), bottom = sum(weights.map((w, k) => w * Math.sqrt(v[k])));
  if (!bottom) { top = Math.sqrt(sum(weights.map((w, k) => w * w / sizes[k]))); bottom = sum(weights.map((w, k) => w / Math.sqrt(sizes[k]))); }
  if (!bottom) { const p = sum(weights.map((w, k) => w * shares[k])); return [p, p]; } // every row was checked
  const z = Z * top / bottom, ends = shares.map((p, k) => wilson(p, sizes[k], z));
  return [0, 1].map(e => sum(weights.map((w, k) => w * ends[k][e])));
}

/**
 * rows: [{ ai: label index, human: label index, 'skip' or null }], labels: names.
 * Returns the AI's share, the true share and its range for every label, and how often the AI is right.
 */
function estimate(rows, labels) {
  const N = rows.length, K = labels.length, size = labels.map(() => 0), found = labels.map(() => labels.map(() => 0));
  let skipped = 0;
  for (const r of rows) {
    size[r.ai]++;
    if (r.human === 'skip') skipped++; else if (r.human !== null) found[r.ai][r.human]++;
  }
  const seen = found.map(sum), checked = sum(seen);
  const groups = labels.map((_, k) => k).filter(k => size[k]);
  const missing = groups.filter(k => seen[k] < Math.min(2, size[k])).map(k => ({ label: k, rows: size[k], need: Math.min(2, size[k]) - seen[k] }));
  if (missing.length || !checked) return { ready: false, N, checked, skipped, size, found, seen, missing };
  const W = groups.map(k => size[k] / N), n = groups.map(k => { const left = 1 - seen[k] / size[k]; return left <= 0 ? Infinity : seen[k] / left; }); // checks count for more when few rows are left
  const share = hit => { const p = groups.map(k => hit(k) / seen[k]), at = sum(p.map((v, i) => v * W[i])), [lo, hi] = range(W, p, n), wobble = sum(p.map((v, i) => (Number.isFinite(n[i]) ? W[i] ** 2 * v * (1 - v) / n[i] : 0))); return { at, lo: Math.min(lo, at), hi: Math.max(hi, at), wobble }; };
  const out = labels.map((name, j) => {
    const t = share(k => found[k][j]), trust = size[j] ? found[j][j] / seen[j] : null;
    return { name, ai: size[j] / N, ...t, rows: size[j], checked: seen[j], trust, trustRange: size[j] ? wilson(trust, n[groups.indexOf(j)]) : null, caught: t.at ? size[j] / N * (trust ?? 0) / t.at : null };
  });
  const alone = sum(out.map(o => o.at * (1 - o.at))) / checked * (1 - checked / N), ours = sum(out.map(o => o.wobble));
  return { ready: true, N, checked, skipped, size, found, seen, labels: out, right: share(k => found[k][k]), worth: ours > 0 && alone > 0 ? Math.round(checked * alone / ours) : null };
}

/** How many checks in all would bring the widest range down to plus or minus `aim`? */
function needed(e, aim = 0.05) {
  const half = Math.max(...e.labels.map(l => (l.hi - l.lo) / 2));
  if (half <= aim) return 0;
  return Math.ceil(1 / (1 / e.N + (1 / e.checked - 1 / e.N) * (aim / half) ** 2)) - e.checked;
}

/** Pick `more` rows to check: at random inside each of the AI's groups, and a few from every group, however small. */
function pick(rows, labels, more, next) {
  const size = labels.map(() => 0), done = labels.map(() => 0), open = labels.map(() => []);
  rows.forEach((r, i) => { size[r.ai]++; if (r.human === null) open[r.ai].push(i); else done[r.ai]++; });
  const total = Math.min(rows.length, sum(done) + more), floor = size.map(s => Math.min(s, 8)), spare = Math.max(0, total - sum(floor)), rest = sum(size) - sum(floor) || 1;
  const want = size.map((s, k) => Math.max(0, floor[k] + spare * (s - floor[k]) / rest - done[k])), all = sum(want) || 1;
  const goal = Math.min(more, sum(open.map(o => o.length))), exact = want.map((w, k) => Math.min(open[k].length, w * goal / all)), take = exact.map(Math.floor);
  for (let left = goal - sum(take); left > 0; left--) { // hand out what rounding left over
    const k = exact.map((e, i) => [open[i].length > take[i] ? e - take[i] : -Infinity, i]).sort((a, b) => b[0] - a[0])[0][1];
    take[k]++;
  }
  return shuffle(open.flatMap((o, k) => shuffle(o, next).slice(0, take[k])), next);
}

// --- Words ------------------------------------------------------------------------------------

function pct(v) {
  const t = v * 100;
  if (t > 0 && t < 0.05) return 'under 0.1%';
  return (t < 9.95 || t > 90.05 && t < 100 ? t.toFixed(1).replace(/\.0$/, '') : String(Math.round(t))) + '%';
}

function report(e, { thing = 'rows', seed } = {}) {
  const lines = e.labels.filter(l => l.ai || l.at).map(l => `- ${l.name}: ${pct(l.at)} (95% range ${pct(l.lo)} to ${pct(l.hi)}). The AI said ${pct(l.ai)}.`);
  return [`An AI model put a label on ${e.N.toLocaleString('en')} ${thing}. One person checked ${e.checked.toLocaleString('en')} of them without seeing the AI’s label.`,
    `The rows to check were picked at random inside each group the AI had made${seed ? ` (seed ${seed})` : ''}. ${e.skipped ? `${e.skipped} more could not be decided and were left out. ` : ''}The AI was right on ${pct(e.right.at)} of all ${thing} (95% range ${pct(e.right.lo)} to ${pct(e.right.hi)}).`,
    'After correcting for its mistakes, the shares are:', ...lines,
    'Method: stratified estimate with the AI’s labels as groups, stratified Wilson intervals (Yan and Su, 2010) with a finite population correction. Using a checked sample to correct a model’s labels is the idea behind prediction-powered inference (Angelopoulos et al., Science, 2023).'].join('\n');
}

// --- Reading the file ----------------------------------------------------------------------------

function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function parseCSV(text) {
  text = text.replace(/^\ufeff/, '');
  const first = text.slice(0, 5000).replace(/"(?:[^"]|"")*"/g, '').split(/\r?\n/)[0];
  const by = [',', ';', '\t', '|'].map(c => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [[]];
  let cell = '', quoted = false, fresh = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && fresh) { quoted = true; fresh = false; }
    else if (c === by) { rows.at(-1).push(cell); cell = ''; fresh = true; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; rows.at(-1).push(cell); cell = ''; fresh = true; rows.push([]); }
    else { cell += c; fresh = false; }
  }
  rows.at(-1).push(cell);
  return rows;
}

/** Excel files are a zip of XML files. Read the first sheet that has rows. */
async function readXLSX(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = {};
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This does not look like a real Excel file. Save it again as .xlsx or .csv.');
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0 && v.getUint32(at, true) === 0x02014b50; i--) {
    const len = v.getUint16(at + 28, true), name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + len));
    files[name] = { method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), from: v.getUint32(at + 42, true) };
    at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  const open = async name => {
    const f = files[name]; if (!f) return '';
    const start = f.from + 30 + v.getUint16(f.from + 26, true) + v.getUint16(f.from + 28, true), data = bytes.subarray(start, start + f.size);
    return new TextDecoder().decode(f.method ? await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : data);
  };
  const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }, plain = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => NAMED[e] ?? (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : m));
  const texts = s => plain([...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));
  const shared = [...(await open('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => texts(m[1] ?? ''));
  const links = Object.fromEntries([...(await open('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map(([m]) => [m.match(/Id="([^"]*)"/)?.[1], m.match(/Target="([^"]*)"/)?.[1]]));
  const sheets = [...(await open('xl/workbook.xml')).matchAll(/<sheet\s[^>]*r:id="([^"]*)"/g)].map(m => links[m[1]]).filter(Boolean).map(t => (t[0] === '/' ? t.slice(1) : 'xl/' + t));
  for (const sheet of sheets) {
    const rows = [];
    for (const [, body] of (await open(sheet)).matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const [, attrs, inner = ''] of body.matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attrs.match(/r="([A-Z]+)/)?.[1], kind = attrs.match(/t="(\w+)"/)?.[1], raw = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? '';
        const col = ref ? [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length;
        while (row.length < col) row.push('');
        row[col] = kind === 's' ? shared[+raw] ?? '' : kind === 'inlineStr' ? texts(inner) : kind === 'b' ? (raw === '1' ? 'TRUE' : 'FALSE') : plain(raw);
      }
      rows.push(row);
    }
    if (rows.length > 1) return rows;
  }
  throw new Error('This Excel file has no rows.');
}

/** Any supported file as { head, rows }, with empty rows and columns removed. */
async function readTable(name, bytes) {
  if (/\.(xls|numbers|ods|docx?|pdf)$/i.test(name)) throw new Error('Please save the table as .csv or .xlsx first.');
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  let rows = (zip ? await readXLSX(bytes) : parseCSV(decode(bytes))).map(r => r.map(c => String(c).trim())).filter(r => r.some(Boolean));
  if (rows.length < 2) throw new Error('This file has no rows. The first line should hold the column names.');
  const wide = Math.max(...rows.slice(0, 200).map(r => r.length)), keep = Array.from({ length: wide }, (_, j) => j).filter(j => rows.some(r => r[j]));
  rows = rows.map(r => keep.map(j => r[j] ?? ''));
  const [head, ...body] = rows;
  return { head: head.map((h, j) => h || `Column ${j + 1}`), rows: body };
}

/** The different values of a column, most common first. "Positive" and "positive " count as the same. */
function values(rows, j) {
  const seen = new Map();
  for (const r of rows) { const k = r[j].toLowerCase().replace(/\s+/g, ' '), s = seen.get(k) || { name: r[j] || '(empty)', key: k, n: 0 }; s.n++; seen.set(k, s); }
  return [...seen.values()].sort((a, b) => b.n - a.n);
}

/** Guess which column holds the text, the AI's label and a person's label. */
function guess({ head, rows }) {
  const cols = head.map((h, j) => { const v = values(rows, j), some = v.filter(x => x.key), filled = rows.length - (v.find(x => !x.key)?.n || 0); return { j, h: h.toLowerCase(), kinds: some.length, set: new Set(some.map(x => x.key)), filled: filled / rows.length, long: sum(rows.map(r => r[j].length)) / (filled || 1) }; });
  const labels = cols.filter(c => c.kinds >= 2 && c.kinds <= 12 && c.kinds <= rows.length / 3 && c.long < 40), human = c => /human|manual|true|truth|gold|person|hand|check|expert|annotator|me\b/.test(c.h), ai = c => /\bai\b|ai_|_ai|gpt|llm|model|predict|auto|bot|machine/.test(c.h);
  const by = c => (ai(c) ? 4 : 0) + (/label|class|categor|sentiment|topic|tag|type/.test(c.h) ? 2 : 0) + c.filled - (human(c) ? 6 : 0);
  const first = labels.slice().sort((a, b) => by(b) - by(a))[0], ok = first && by(first) > 0 ? first : null;
  const second = ok && cols.find(c => c !== ok && human(c) && c.kinds && [...c.set].every(k => ok.set.has(k)));
  const text = cols.filter(c => c !== ok && c !== second).sort((a, b) => b.long * b.filled - a.long * a.filled)[0];
  return { text: text?.j ?? 0, ai: ok?.j ?? -1, human: second?.j ?? -1 };
}

const quote = v => (/[",\n\r;]/.test(v) || /^[=+\-@\t]/.test(v) ? `"${(/^[=+\-@\t]/.test(v) ? "'" : '') + v.replace(/"/g, '""')}"` : v);
const toCSV = rows => '\ufeff' + rows.map(r => r.map(c => quote(String(c))).join(',')).join('\r\n') + '\r\n';

// --- An example with a known answer ------------------------------------------------------------------

const KINDS = [ // [share, what it really is, what the AI says, texts]
  [0.2, 'complaint', { complaint: 0.96, suggestion: 0.04 }, ['The {a} was {b} for the whole stay.', 'We told them twice and the {a} was still {b}.', 'I would not come back. The {a} was {b}.', 'The {a} was {b}, and nobody cared.']],
  [0.18, 'complaint', { praise: 0.7, complaint: 0.3 }, ['Lovely staff, shame that the {a} was {b}.', 'Great location and a beautiful view. The {a} was {b} though.', 'A charming place, if you do not mind that the {a} is {b}.', 'Wonderful breakfast! We only wish the {a} had not been {b}.']],
  [0.38, 'praise', { praise: 0.97, complaint: 0.03 }, ['The {c} was excellent, thank you!', 'Best {c} we have had in years.', 'Everything was perfect, above all the {c}.', 'We loved the {c} and will be back.']],
  [0.13, 'question', { question: 0.95, suggestion: 0.05 }, ['Is the {c} included in the price?', 'Can we book the {c} for two people?', 'What time does the {c} start?', 'Do you still offer the {c} in winter?']],
  [0.11, 'suggestion', { suggestion: 0.72, complaint: 0.28 }, ['It would help to have a sign for the {a}.', 'Maybe replace the {a} next season.', 'Please add a photo of the {c} to the website.', 'You could offer the {c} earlier in the day.']]];
const TROUBLE = [['shower', 'cold'], ['bed', 'too soft'], ['heating', 'broken'], ['lift', 'out of order'], ['wifi', 'very slow'], ['window', 'stuck'], ['kettle', 'dirty'], ['carpet', 'damp'], ['television', 'broken'], ['air conditioning', 'noisy']];
const TREATS = ['breakfast', 'garden', 'pool', 'dinner', 'boat trip', 'terrace', 'yoga class', 'wine tasting', 'room service', 'airport shuttle'];

function example(count = 1200, seed = 11) {
  const next = random(seed), one = a => a[Math.floor(next() * a.length)], by = o => { let u = next(); for (const k in o) if ((u -= o[k]) < 0) return k; return Object.keys(o)[0]; };
  const rows = Array.from({ length: count }, () => {
    let u = next(), k = 0; while (k < KINDS.length - 1 && (u -= KINDS[k][0]) >= 0) k++;
    const [a, b] = one(TROUBLE), words = { a, b, c: one(TREATS) };
    return [one(KINDS[k][3]).replace(/\{(\w)\}/g, (_, w) => words[w]), by(KINDS[k][2]), KINDS[k][1]];
  });
  return { head: ['Review', 'AI label'], rows: rows.map(r => r.slice(0, 2)), truth: rows.map(r => r[2]) };
}

if (typeof module !== 'undefined') module.exports = { estimate, needed, pick, range, wilson, random, shuffle, report, pct, parseCSV, readXLSX, readTable, values, guess, toCSV, example, decode };
