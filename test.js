'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { estimate, needed, pick, wilson, random, report, pct, parseCSV, readTable, guess, toCSV, example, decode } = require('./core.js');

const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const bytes = s => new TextEncoder().encode(s);

/** A made-up population: how common each label is, and what the AI turns it into. */
function people(next, N, prior, turns) {
  const draw = p => { let u = next(), k = 0; while (k < p.length - 1 && (u -= p[k]) >= 0) k++; return k; };
  return Array.from({ length: N }, () => { const real = draw(prior); return { real, ai: draw(turns[real]), human: null }; });
}
const check = (rows, labels, n, next) => { const r = rows.map(x => ({ ...x })); pick(r, labels, n, next).forEach(i => { r[i].human = r[i].real; }); return r; };

test('a small case worked out by hand', () => {
  // The AI called 80 rows A and 20 rows B. We checked 10 of each: 8 of the As are A, 5 of the Bs are really A.
  const rows = [...Array(80)].map((_, i) => ({ ai: 0, human: i < 8 ? 0 : i < 10 ? 1 : null })).concat([...Array(20)].map((_, i) => ({ ai: 1, human: i < 5 ? 0 : i < 10 ? 1 : null })));
  const e = estimate(rows, ['A', 'B']);
  near(e.labels[0].ai, 0.8); near(e.labels[0].at, 0.8 * 0.8 + 0.2 * 0.5); near(e.labels[1].at, 0.26); near(e.right.at, 0.8 * 0.8 + 0.2 * 0.5);
  near(e.labels[0].trust, 0.8); near(e.labels[0].caught, 0.64 / 0.74); assert.equal(e.checked, 20);
  assert.ok(e.labels[0].lo < 0.74 && e.labels[0].hi > 0.74);
  near(wilson(0.5, 100)[0], 0.4038, 0.0001); near(wilson(0, 10)[1], 0.2775, 0.0001); // from the usual Wilson tables
});

test('the range holds the true share about 95 times in 100, for good and bad AIs', () => {
  const next = random(42), even = (k, acc) => Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? acc : (1 - acc) / (k - 1)))), results = [];
  for (const [name, prior, turns] of [['two labels', [0.5, 0.5], even(2, 0.85)], ['one is rare', [0.95, 0.05], even(2, 0.92)], ['four labels', [0.4, 0.3, 0.2, 0.1], even(4, 0.8)], ['a poor AI', [0.7, 0.3], even(2, 0.6)],
    ['one kind is missed', [0.6, 0.4], [[0.98, 0.02], [0.5, 0.5]]]]) for (const n of [60, 150]) {
    const rows = people(next, 1500, prior, turns), truth = prior.map((_, k) => rows.filter(r => r.real === k).length / rows.length), off = prior.map(() => 0);
    let hit = 0, all = 0;
    for (let i = 0; i < 250; i++) { const e = estimate(check(rows, prior.map(String), n, next), prior.map(String)); e.labels.forEach((l, k) => { all++; hit += truth[k] >= l.lo - 1e-9 && truth[k] <= l.hi + 1e-9; off[k] += l.at - truth[k]; }); }
    assert.ok(hit / all > 0.92, `${name}, ${n} checks: ${hit / all}`);
    off.forEach(o => assert.ok(Math.abs(o / 250) < 0.012, `${name} is off by ${o / 250}`)); // no lean to one side
    results.push(hit / all);
  }
  const mean = results.reduce((a, b) => a + b) / results.length;
  assert.ok(mean > 0.945 && mean < 0.985, String(mean));
});

test('checking every row gives the exact answer', () => {
  const next = random(1), rows = people(next, 80, [0.6, 0.4], [[0.8, 0.2], [0.3, 0.7]]), done = check(rows, ['a', 'b'], 80, next), e = estimate(done, ['a', 'b']);
  const truth = rows.filter(r => r.real === 0).length / 80;
  near(e.labels[0].at, truth); near(e.labels[0].lo, truth); near(e.labels[0].hi, truth); assert.equal(needed(e), 0);
});

test('picks rows at random, some from every group, and never twice', () => {
  const next = random(9), rows = [...Array(970).fill(0), ...Array(25).fill(1), ...Array(5).fill(2)].map(ai => ({ ai, human: null }));
  const first = pick(rows, ['a', 'b', 'c'], 100, next), count = k => first.filter(i => rows[i].ai === k).length;
  assert.equal(first.length, 100); assert.equal(new Set(first).size, 100); assert.equal(count(2), 5); assert.ok(count(1) >= 8 && count(0) >= 80);
  first.forEach(i => { rows[i].human = 0; });
  const more = pick(rows, ['a', 'b', 'c'], 50, next);
  assert.equal(more.length, 50); assert.ok(more.every(i => rows[i].human === null));
  assert.equal(pick(rows, ['a', 'b', 'c'], 5000, next).length, 900);
  const hits = Array(1000).fill(0); for (let i = 0; i < 400; i++) pick(rows.map(r => ({ ...r, human: null })), ['a', 'b', 'c'], 100, next).forEach(j => hits[j]++);
  const spread = hits.slice(0, 970); assert.ok(Math.min(...spread) > 12 && Math.max(...spread) < 65, `${Math.min(...spread)} ${Math.max(...spread)}`);
});

test('says when a group has not been checked, and leaves out the ones you skipped', () => {
  const rows = [{ ai: 0, human: 0 }, { ai: 0, human: 1 }, { ai: 0, human: 'skip' }, { ai: 1, human: null }, { ai: 1, human: null }];
  const e = estimate(rows, ['a', 'b']);
  assert.equal(e.ready, false); assert.deepEqual(e.missing, [{ label: 1, rows: 2, need: 2 }]); assert.equal(e.skipped, 1);
  assert.equal(estimate([{ ai: 0, human: null }], ['a']).ready, false);
});

test('says how many more checks would help, and it is about right', () => {
  const next = random(4), rows = people(next, 5000, [0.5, 0.5], [[0.8, 0.2], [0.2, 0.8]]), labels = ['a', 'b'];
  const e = estimate(check(rows, labels, 100, next), labels), more = needed(e, 0.05);
  assert.ok(more > 30 && more < 400, String(more));
  const wide = l => (l.hi - l.lo) / 2; let mean = 0; for (let i = 0; i < 20; i++) mean += wide(estimate(check(rows, labels, 100 + more, next), labels).labels[0]) / 20;
  near(mean, 0.05, 0.012);
  assert.ok(e.worth > 120, 'a fair AI makes each check worth more');
});

test('the example hides complaints from the AI, and the check finds them', () => {
  const x = example(), labels = ['complaint', 'praise', 'question', 'suggestion'], rows = x.rows.map((r, i) => ({ ai: labels.indexOf(r[1]), real: labels.indexOf(x.truth[i]), human: null }));
  const truth = x.truth.filter(t => t === 'complaint').length / 1200, e = estimate(check(rows, labels, 100, random(11)), labels).labels[0];
  assert.ok(truth - e.ai > 0.07); assert.ok(e.ai < e.lo, 'the AI’s count is outside the range'); assert.ok(truth > e.lo && truth < e.hi);
  assert.ok(x.rows.every(r => !/[{}]|undefined/.test(r[0])));
  const text = report(estimate(check(rows, labels, 100, random(11)), labels), { thing: 'reviews', seed: 11 });
  assert.match(text, /1,200 reviews/); assert.match(text, /seed 11/); assert.doesNotMatch(text, /NaN|undefined|null/);
});

test('reads CSV files from any program', async () => {
  assert.deepEqual(parseCSV('a,b\n"x, ""y""\nz",2\n').slice(0, 2), [['a', 'b'], ['x, "y"\nz', '2']]);
  assert.deepEqual(parseCSV('a;b\r\n1,5;2\r\n')[1], ['1,5', '2']); assert.deepEqual(parseCSV('a\tb\n1\t2')[1], ['1', '2']);
  assert.deepEqual(parseCSV('size,b\n5" pipe,2')[1], ['5" pipe', '2']);
  assert.equal(decode(new Uint8Array([0x63, 0x61, 0x66, 0xe9])), 'café');
  assert.equal(decode(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x62, 0])), 'ab');
  const t = await readTable('x.csv', bytes('\ufeffText,,Label\nhello,,good\n,,\nbye,,bad\n'));
  assert.deepEqual(t, { head: ['Text', 'Label'], rows: [['hello', 'good'], ['bye', 'bad']] });
  await assert.rejects(readTable('x.csv', bytes('only a heading')), /no rows/); await assert.rejects(readTable('x.pdf', bytes('a')), /\.csv or \.xlsx/);
});

/** The smallest zip writer that will do. */
function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = zlib.deflateRawSync(Buffer.from(text)), n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, data); dir.push(c, n); at += 30 + n.length + data.length;
  }
  const end = Buffer.alloc(22), d = Buffer.concat(dir); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, end]));
}

test('reads Excel files', async () => {
  const book = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Empty" sheetId="1" r:id="rId1"/><sheet name="Data" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="t" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Text</t></si><si><r><t>Tom &amp; </t></r><r><t xml:space="preserve">Ana &#x1F600;</t></r><rPh sb="0" eb="1"><t>no</t></rPh></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Label</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"/><c r="C2" t="str"><f>A1</f><v>good</v></c></row><row r="3"><c r="A3"><v>4.5</v></c><c r="C3" t="b"><v>1</v></c></row></sheetData></worksheet>' });
  assert.deepEqual(await readTable('x.xlsx', book), { head: ['Text', 'Label'], rows: [['Tom & Ana 😀', 'good'], ['4.5', 'TRUE']] });
  await assert.rejects(readTable('x.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, ...Array(40).fill(0)])), /real Excel file/);
});

test('guesses the columns', () => {
  const make = (head, row) => ({ head, rows: Array.from({ length: 40 }, (_, i) => row(i)) });
  assert.deepEqual(guess(make(['id', 'Comment', 'gpt_label', 'human_label'], i => [String(i), `a longer comment number ${i}`, i % 3 ? 'good' : 'bad', i < 9 ? 'good' : ''])), { text: 1, ai: 2, human: 3 });
  assert.deepEqual(guess(make(['Sentiment', 'Tweet'], i => [i % 2 ? 'pos' : 'neg', `tweet ${i} about something`])), { text: 1, ai: 0, human: -1 });
  assert.equal(guess(make(['a', 'b'], i => [`text ${i}`, String(i)])).ai, -1);
});

test('writes percentages and safe CSV files', () => {
  assert.deepEqual([0.361, 0.024, 0.0001, 0, 1, 0.995, 0.5].map(pct), ['36%', '2.4%', 'under 0.1%', '0%', '100%', '99.5%', '50%']);
  assert.equal(toCSV([['a', 'x, "y"'], ['=1+1', 'two\nlines']]), '\ufeffa,"x, ""y"""\r\n"\'=1+1","two\nlines"\r\n');
});
