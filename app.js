'use strict';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const show = name => { for (const s of ['start', 'check', 'result']) $(s).hidden = s !== name; scrollTo(0, 0); };
const many = (n, one) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;

let table, rows, labels, textCol, queue, at, seed, truth, key, thing = 'rows';

// --- Load ------------------------------------------------------------------------------------

async function load(name, bytes) {
  $('problem').hidden = true; $('setup').hidden = true;
  try { ready(await readTable(name, bytes), null); } catch (e) { $('problem').textContent = e.message; $('problem').hidden = false; }
}
function ready(t, real) {
  table = t; truth = real; thing = real ? 'reviews' : 'rows';
  const g = guess(t), fill = (id, none) => $(id).replaceChildren(...(none ? [el('option', { value: -1, textContent: none })] : []), ...t.head.map((h, j) => el('option', { value: j, textContent: h })));
  fill('text'); fill('ai', 'Choose a column'); fill('human', 'No column'); $('text').value = g.text; $('ai').value = g.ai; $('human').value = g.human;
  $('sample').hidden = true;
  $('found').textContent = `${many(t.rows.length, 'row')} found`;
  $('setup').hidden = false; describe(); $('found').focus({ preventScroll: true }); $('setup').scrollIntoView({ block: 'nearest' });
}
function describe() {
  const j = +$('ai').value, v = j < 0 ? [] : values(table.rows, j), full = v.length >= 2 && v.length <= 20;
  $('kinds').textContent = !full ? '' : `The AI’s labels: ${v.map(x => `${x.name} (${x.n.toLocaleString('en')})`).join(', ')}`;
  $('wrong').hidden = j < 0 || full; $('wrong').textContent = v.length < 2 ? 'This column has only one value, so there is nothing to compare.' : `This column has ${v.length} different values. Pick the column with the AI’s labels, with at most 20 kinds.`;
  $('go').disabled = !full;
  $('count').max = table.rows.length;
}
for (const id of ['text', 'ai', 'human']) $(id).addEventListener('change', describe);
$('file').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) load(f.name, new Uint8Array(await f.arrayBuffer())); });
for (const [type, on] of [['dragover', true], ['dragleave', false], ['drop', false]]) $('drop').addEventListener(type, e => { e.preventDefault(); $('drop').classList.toggle('over', on); });
$('drop').addEventListener('drop', async e => { const f = e.dataTransfer.files[0]; if (f) load(f.name, new Uint8Array(await f.arrayBuffer())); });
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());
$('try').addEventListener('click', () => { const x = example(); ready({ head: x.head, rows: x.rows }, x.truth); });

// --- Remember the work, but only row numbers and answers, never the texts ------------------------------

const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
function keep() {
  if (truth) return;
  try { localStorage.setItem(key, JSON.stringify({ seed, queue, at, human: rows.map((r, i) => [i, r.human]).filter(([, h]) => h !== null) })); } catch { /* private window */ }
}
function resume() { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }

$('setup').addEventListener('submit', e => {
  e.preventDefault();
  const a = +$('ai').value, h = +$('human').value, v = values(table.rows, a), names = v.map(x => x.name), find = new Map(v.map((x, i) => [x.key, i])), code = s => s.toLowerCase().replace(/\s+/g, ' ');
  textCol = +$('text').value; labels = names;
  if (h >= 0) for (const x of values(table.rows, h)) if (x.key && !find.has(x.key) && labels.length < 20) { find.set(x.key, labels.length); labels.push(x.name); }
  rows = table.rows.map(r => ({ ai: find.get(code(r[a])), human: h >= 0 && r[h] ? find.get(code(r[h])) ?? null : null }));
  key = 'truecount-' + hash(JSON.stringify([table.head, table.rows.length, textCol, a, h, table.rows.slice(0, 200), table.rows.at(-1)]));
  const old = !truth && resume(), want = Math.max(10, Math.min(rows.length, Math.round(+$('count').value) || 100));
  if (old) { ({ seed, queue, at } = old); old.human.forEach(([i, x]) => { rows[i].human = x; }); if (at < queue.length) return step(); return result(); }
  seed = truth ? 11 : 1 + Math.floor(Math.random() * 9999); at = 0; queue = [];
  if (h >= 0 && estimate(rows, labels).ready) return result();
  deal(want);
});
function deal(n) { queue = [...queue.slice(0, at), ...pick(rows, labels, n, random(seed + at))]; keep(); step(); }

// --- Check -------------------------------------------------------------------------------------

function step() {
  if (at >= queue.length) return result();
  const r = rows[queue[at]], text = table.rows[queue[at]][textCol] || '(empty)', first = $('check').hidden;
  if (first) show('check');
  $('where').textContent = `${at + 1} of ${queue.length}`;
  $('done').max = queue.length; $('done').value = at;
  $('words').textContent = text; $('words').classList.toggle('long', text.length > 420); $('words').scrollTop = 0;
  $('ballot').replaceChildren(...labels.map((l, k) => { const b = el('button', { type: 'button', className: r.human === k ? 'chosen' : '' }, el('kbd', { textContent: k < 9 ? k + 1 : '' }), el('span', { textContent: l }), el('i')); b.addEventListener('click', () => choose(k)); return b; }));
  $('back').disabled = at === 0; $('auto').hidden = !truth; $('peek').hidden = !estimate(rows, labels).ready;
  if (first) $('words').focus({ preventScroll: true });
}
let busy = false;
function choose(k) {
  if (busy) return;
  rows[queue[at]].human = k;
  const b = $('ballot').children[k], held = $('ballot').contains(document.activeElement);
  [...$('ballot').children].forEach(x => x.classList.remove('chosen')); b?.classList.add('chosen');
  busy = true;
  setTimeout(() => { busy = false; at++; keep(); step(); if (held && !$('check').hidden) $('ballot').children[Math.max(0, k)]?.focus({ preventScroll: true }); }, k === 'skip' ? 0 : 130);
}
$('skip').addEventListener('click', () => choose('skip'));
$('back').addEventListener('click', () => { if (at) { at--; step(); } });
$('peek').addEventListener('click', () => result());
$('auto').addEventListener('click', () => { while (at < queue.length) { rows[queue[at]].human = labels.indexOf(truth[queue[at]]); at++; } result(); });
addEventListener('keydown', e => {
  if ($('check').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[1-9]$/.test(e.key) && +e.key <= labels.length) { e.preventDefault(); choose(+e.key - 1); }
  else if (e.key === 'Backspace') { e.preventDefault(); $('back').click(); }
});

// --- Result ------------------------------------------------------------------------------------

function result() {
  const e = estimate(rows, labels);
  if (!e.ready) { // someone's own checks can miss a whole group: add the few that are needed
    if (at >= queue.length) { const add = e.missing.flatMap(m => rows.map((r, i) => [r, i]).filter(([r]) => r.ai === m.label && r.human === null).slice(0, m.need).map(([, i]) => i)); if (add.length) { queue.push(...add); return step(); } }
    $('problem').textContent = 'Too few rows could be decided. Check some more, or merge labels that are hard to tell apart.'; $('problem').hidden = false; return show('start');
  }
  show('result');
  const shown = e.labels.filter(l => l.ai || l.at), off = shown.filter(l => l.ai < l.lo || l.ai > l.hi).sort((a, b) => Math.abs(b.ai - b.at) - Math.abs(a.ai - a.at))[0];
  $('headline').textContent = off ? `“${off.name}” is about ${pct(off.at)}, not ${pct(off.ai)}` : 'The AI’s count holds up';
  $('sub').textContent = `${off ? `The AI counts too ${off.ai > off.at ? 'many' : 'few'}. ` : 'Every share the AI gave is inside the range your checks allow. '}You checked ${many(e.checked, 'row')}${e.skipped ? ` and could not decide ${e.skipped}` : ''}. The AI was right on ${pct(e.right.at)} of the ${thing}, somewhere from ${pct(e.right.lo)} to ${pct(e.right.hi)}.${truth ? ' These reviews are made up, so the real answer is known. It is marked below.' : ''}`;
  chart($('chart'), shown, truth); $('reallegend').hidden = !truth;
  const extra = needed(e), next = Math.min(Math.max(10, extra ? Math.min(extra, 50) : 25), rows.filter(r => r.human === null).length);
  $('more').hidden = !next; $('more').textContent = `Check ${next} more`; $('more').onclick = () => { deal(next); };
  $('help').textContent = [extra ? `About ${extra.toLocaleString('en')} more would bring every range down to 5 points either way.` : 'Every range is already within 5 points either way.', e.worth > e.checked * 1.15 ? `With the AI’s help, your ${e.checked} checks tell you as much as ${e.worth.toLocaleString('en')} without it.` : ''].filter(Boolean).join(' ');
  trust(e); differences();
  $('report').value = report(e, { thing, seed: queue.length ? seed : null });
  $('copy').textContent = 'Copy the text'; fit();
  $('headline').focus({ preventScroll: true });
}

const fit = () => { const r = $('report'); r.style.height = 'auto'; r.style.height = r.scrollHeight + 4 + 'px'; };
addEventListener('resize', () => { if (!$('result').hidden) fit(); });

function chart(box, shown, truth) {
  const top = Math.max(...shown.map(l => Math.max(l.hi, l.ai))), max = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1].find(m => m >= top) ?? 1, x = v => v / max * 100 + '%', real = l => (truth ? truth.filter(t => t === l.name).length / truth.length : null);
  const put = (cls, v) => { const i = el('i', { className: cls }); i.style.left = x(v); return i; };
  const step = max <= 0.1 ? 0.02 : max <= 0.2 ? 0.05 : max <= 0.5 ? 0.1 : 0.2, ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
  box.replaceChildren(el('div', { className: 'axis', ariaHidden: 'true' }, el('div', {}, ...ticks.map(v => { const s = el('span', { textContent: Math.round(v * 100) + '%' }); s.style.left = x(v); return s; }))), ...shown.map(l => {
    const span = put('span', l.lo); span.style.width = (l.hi - l.lo) / max * 100 + '%';
    const track = el('div', { className: 'track' }, span, put('dot', l.at), put('ring', l.ai), truth ? put('tick', real(l)) : null); track.setAttribute('aria-hidden', 'true');
    return el('div', { className: 'line' }, el('b', { textContent: l.name }), track, el('p', { textContent: `The AI said ${pct(l.ai)}. It is about ${pct(l.at)}, somewhere from ${pct(l.lo)} to ${pct(l.hi)}.${truth ? ` The real answer is ${pct(real(l))}.` : ''}` }));
  }));
}

function trust(e) {
  const cell = (big, small) => el('td', {}, big, small ? el('small', { textContent: small }) : null);
  $('trust').replaceChildren(el('thead', {}, el('tr', {}, ...['The AI’s label', 'When it says this, it is right', 'It finds this many of the real ones', 'When it is wrong, it is usually'].map(t => el('th', { scope: 'col', textContent: t })))),
    el('tbody', {}, ...e.labels.map((l, k) => {
      const wrong = e.found[k].map((n, j) => [n, j]).filter(([n, j]) => n && j !== k).sort((a, b) => b[0] - a[0])[0];
      return el('tr', {}, el('th', { scope: 'row', textContent: l.name }), l.trust === null ? cell('The AI never used it') : cell(pct(l.trust), `${e.found[k][k]} of ${l.checked} checked, range ${pct(l.trustRange[0])} to ${pct(l.trustRange[1])}`), cell(l.caught === null ? 'None found' : `About ${pct(Math.min(1, l.caught))}`), cell(wrong ? `“${labels[wrong[1]]}”` : l.trust === null ? '' : 'Not wrong in your checks', wrong ? many(wrong[0], 'time') : ''));
    })));
}

function differences() {
  const list = rows.map((r, i) => [r, i]).filter(([r]) => typeof r.human === 'number' && r.human !== r.ai);
  $('differ').hidden = !list.length; $('differ').querySelector('summary').textContent = `Where you and the AI disagree (${list.length})`;
  $('differ').querySelector('ul').replaceChildren(...list.slice(0, 200).map(([r, i]) => {
    const pickOne = el('select', {}, ...labels.map((l, k) => el('option', { value: k, textContent: l, selected: k === r.human })));
    pickOne.setAttribute('aria-label', 'Your label'); pickOne.addEventListener('change', () => { r.human = +pickOne.value; keep(); const open = $('differ').open, y = scrollY; result(); $('differ').open = open; scrollTo(0, y); });
    return el('li', {}, el('span', {}, table.rows[i][textCol].slice(0, 400), el('small', { textContent: `The AI said “${labels[r.ai]}”` })), pickOne);
  }));
}

$('copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('report').value); } catch { $('report').select(); document.execCommand('copy'); } $('copy').textContent = 'Copied'; });
$('save').addEventListener('click', () => {
  const out = [[...table.head, 'Checked by hand'], ...table.rows.map((r, i) => [...r, rows[i].human === null ? '' : rows[i].human === 'skip' ? 'cannot tell' : labels[rows[i].human]])];
  const a = el('a', { href: URL.createObjectURL(new Blob([toCSV(out)], { type: 'text/csv' })), download: 'truecount-checks.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});
$('again').addEventListener('click', () => { $('setup').hidden = true; show('start'); $('file').focus(); });

{ // what the first screen shows: the example, checked with its known answers
  const x = example(), names = values(x.rows, 1).map(v => v.name), r = x.rows.map(q => ({ ai: names.indexOf(q[1]), human: null }));
  pick(r, names, 100, random(11)).forEach(i => { r[i].human = names.indexOf(x.truth[i]); });
  chart($('samplechart'), estimate(r, names).labels, null);
}
