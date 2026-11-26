'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Q = require('../core.js');
const sample = name => fs.readFileSync(path.join(__dirname, '../samples', name), 'utf8');
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

function fixture() {
  const p = Q.newProject();
  Q.addSource(p, { name: 'Invented', type: 'fieldnote', mode: 'speakers',
    text: 'Mira: one two three four\nTheo: five six\nMira: seven eight nine ten' });
  Q.addSource(p, { name: 'Invented second', type: 'writeup', text: 'eleven twelve' });
  p.codes.push({ id: 'x', name: 'Access', builtin: false }, { id: 'y', name: 'Learning', builtin: false });
  return p;
}
function code(p, unit, id, coder = 'A', evidence = '') {
  p.codings.push({ unit_id: unit, code_id: id, coder, value: null, evidence, meta: {}, ts: '' });
}
function review(p, unit, coder) {
  p.codings.push({ unit_id: unit, code_id: null, coder, value: null, evidence: '', meta: { reviewed: true }, ts: '' });
}

test('classic browser global exposes the same API without CommonJS', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../core.js'), 'utf8'), sandbox);
  assert.equal(sandbox.window.QCA.wordCount('a b'), 2);
  assert.deepEqual(Object.keys(sandbox.window.QCA), Object.keys(Q));
});

test('paragraph mode trims, splits whitespace blank lines, normalizes BOM and CRLF', () => {
  assert.deepEqual(Q.unitizeParagraphs('\uFEFF first line\r\ncontinued\r\n \t\r\n second \r\n\r\n'), [
    { speaker: null, text: 'first line\ncontinued', word_count: 3 },
    { speaker: null, text: 'second', word_count: 1 }
  ]);
  assert.deepEqual(Q.unitizeParagraphs(' \n\n '), []);
  assert.equal(Q.unitizeParagraphs(sample('fieldnote.txt')).length, 3);
});

test('speaker mode handles plain and Markdown labels and continuation lines', () => {
  assert.deepEqual(Q.unitizeSpeakers('\uFEFFIntro\r\nMira: Hello\r\ncontinued\r\n\r\n**Theo:** Hi\r\nMira: Again'), [
    { speaker: null, text: 'Intro', word_count: 1 },
    { speaker: 'Mira', text: 'Hello\ncontinued', word_count: 2 },
    { speaker: 'Theo', text: 'Hi', word_count: 1 },
    { speaker: 'Mira', text: 'Again', word_count: 1 }
  ]);
  assert.deepEqual(Q.unitizeSpeakers('Mira:\n\n**Theo:**'), []);
  const turns = Q.unitizeSpeakers(sample('writeup.md'));
  assert.equal(turns.filter(u => u.speaker).length, 4);
  assert.ok(turns.some(u => u.speaker === 'Theo'));
});

test('VTT sample has 20 cues, five speakers, and 15 merged turns without metadata', () => {
  const text = '\uFEFF' + sample('focus-group.vtt').replace(/\n/g, '\r\n');
  const cues = Q.parseVtt(text);
  assert.equal(cues.length, 20);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 4);
  const units = Q.unitizeVtt(text);
  assert.equal(units.length, 15);
  assert.equal(new Set(units.map(u => u.speaker)).size, 5);
  assert.match(units[0].text, /entrance\. The small sign/);
  units.forEach(u => {
    assert.doesNotMatch(u.text, /WEBVTT|-->|\d{2}:\d{2}|^\d+$/m);
    assert.doesNotMatch(u.text, /Entirely invented discussion/);
    assert.equal(u.word_count, Q.wordCount(u.text));
  });
});

test('VTT skips notes, style, region, malformed blocks; supports voice tags and anonymous cues', () => {
  const text = 'WEBVTT\n\nSTYLE\n::cue { color: white; }\n\nREGION\nid:r1\n\nNOTE hi\nsecret\n\n' +
    'id-one\n01:02:03.000 --> 01:02:05.000 align:start\n<v Mira>Hello &amp; <b>welcome</b></v>\n\n' +
    '00:02.000 --> 00:03.000\nUnlabeled\n\n00:03.000 --> 00:04.000\nAnother cue\n\nbroken\nnot timing';
  const cues = Q.parseVtt(text);
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[0], { start: 3723, end: 3725, speaker: 'Mira', text: 'Hello & welcome' });
  assert.equal(Q.unitizeVtt(text).length, 3);
  assert.deepEqual(Q.unitizeVtt('WEBVTT\n\nNOTE only'), []);
});

test('word counts use whitespace tokens, including Unicode, and handle empty text', () => {
  assert.equal(Q.wordCount(''), 0);
  assert.equal(Q.wordCount(' \t\n'), 0);
  assert.equal(Q.wordCount('\uFEFFone\ttwo\nthree\u00a0four!'), 4);
  assert.equal(Q.wordCount('種を 分ける'), 2);
  assert.equal(Q.wordCount('hello-world...'), 1);
});

test('new project and addSource implement schema, unique IDs, copied attrs and creation logs', () => {
  const p = Q.newProject();
  assert.deepEqual(Object.keys(p), ['version', 'sources', 'units', 'codes', 'codings', 'memos', 'log']);
  assert.equal(p.version, 1);
  assert.deepEqual(p.codes.map(c => c.name), ['Good quote', 'Struggling to code', 'Left off here']);
  assert.ok(p.codes.every(c => c.builtin && c.kind === 'nominal'));
  const attrs = { setting: 'invented room' };
  const source = Q.addSource(p, { name: 'First', text: 'one\n\ntwo', attrs });
  attrs.setting = 'changed';
  assert.equal(source.attrs.setting, 'invented room');
  Q.addSource(p, { text: 'three' });
  assert.deepEqual(p.units.map(u => u.id), ['u1', 'u2', 'u3']);
  assert.deepEqual(p.units.map(u => u.index), [0, 1, 0]);
  assert.deepEqual(p.units.map(u => u.source_id), ['s1', 's1', 's2']);
  assert.equal(p.log.filter(l => l.action === 'unit.create').length, 3);
  assert.equal(p.log.filter(l => l.action === 'source.create').length, 2);
  assert.ok(p.log.every(l => !Number.isNaN(Date.parse(l.ts))));
  const detail = { nested: { value: 1 } };
  Q.appendLog(p, 'example', detail);
  detail.nested.value = 2;
  assert.equal(p.log.at(-1).detail.nested.value, 1);
  assert.equal(Q.generateId([{ id: 's1' }, { id: 's3' }], 's'), 's2');
});

test('invalid source arguments fail before mutating project', () => {
  const p = Q.newProject(), before = JSON.stringify(p);
  assert.throws(() => Q.addSource(p, { type: 'pdf' }), /Invalid source type/);
  assert.throws(() => Q.addSource(p, { mode: 'unknown' }), /Invalid unitizing mode/);
  assert.equal(JSON.stringify(p), before);
});

test('frequencies deduplicate per coder and use whole-selection denominators', () => {
  const p = fixture();
  code(p, 'u1', 'x'); code(p, 'u1', 'x'); code(p, 'u3', 'x');
  code(p, 'u2', 'x', 'llm'); code(p, 'missing', 'x');
  const row = Q.frequencies(p).find(r => r.code_id === 'x' && r.coder === 'A');
  assert.equal(row.units_coded, 2);
  assert.equal(row.total_units, 4);
  assert.equal(row.total_words, 12);
  near(row.share, 0.5); near(row.rate_per_1000_words, 2 / 12 * 1000);
  assert.equal(Q.frequencies(p).find(r => r.code_id === 'x' && r.coder === 'llm').units_coded, 1);
  const filtered = Q.frequencies(p, { source_id: 's1', speaker: 'Mira', coders: ['A'] }).find(r => r.code_id === 'x');
  assert.equal(filtered.total_units, 2); assert.equal(filtered.total_words, 8);
  near(filtered.rate_per_1000_words, 250);
  const empty = Q.frequencies(p, { source_id: 'missing' })[0];
  assert.equal(empty.share, 0); assert.equal(empty.rate_per_1000_words, 0);
});

test('matrix groups counts and rate denominators by speaker and source type', () => {
  const p = fixture(); code(p, 'u1', 'x'); code(p, 'u3', 'x'); code(p, 'u4', 'x');
  const speaker = Q.matrix(p, 'speaker').find(r => r.code_id === 'x' && r.coder === 'A' && r.group === 'Mira');
  assert.equal(speaker.units_coded, 2); assert.equal(speaker.total_words, 8);
  near(speaker.rate_per_1000_words, 250); assert.equal(speaker.share, 1);
  const type = Q.matrix(p, 'source_type').find(r => r.code_id === 'x' && r.coder === 'A' && r.group === 'writeup');
  assert.equal(type.units_coded, 1); near(type.rate_per_1000_words, 500);
  assert.ok(Q.matrix(p, 'speaker').some(r => r.group === null));
  assert.throws(() => Q.matrix(p, 'other'), /Invalid matrix dimension/);
});

test('co-occurrence counts unordered distinct pairs per coder once per unit', () => {
  const p = fixture();
  code(p, 'u1', 'x'); code(p, 'u1', 'x'); code(p, 'u1', 'y');
  code(p, 'u2', 'x'); code(p, 'u2', 'y', 'llm');
  const rows = Q.cooccurrence(p);
  const pair = rows.find(r => r.code_a === 'x' && r.code_b === 'y' && r.coder === 'A');
  assert.equal(pair.units_coded, 1); near(pair.rate_per_1000_words, 1000 / 12);
  assert.equal(rows.find(r => r.code_a === 'x' && r.code_b === 'y' && r.coder === 'llm').units_coded, 0);
  assert.ok(rows.every(r => r.code_a !== r.code_b));
  assert.equal(rows.filter(r => r.code_a === 'y' && r.code_b === 'x').length, 0);
});

test('word frequency handles stopwords, case, Unicode and deterministic ordering', () => {
  const p = Q.newProject(); Q.addSource(p, { text: 'The seed, SEED grows.\n\nA pot grows 日本語.' });
  assert.deepEqual(Q.wordFrequency(p), [
    { word: 'grows', count: 2 }, { word: 'seed', count: 2 }, { word: 'pot', count: 1 }, { word: '日本語', count: 1 }
  ]);
  assert.ok(Q.wordFrequency(p, { stopwords: [] }).some(r => r.word === 'the'));
  assert.ok(!Q.wordFrequency(p, { stopwords: ['SEED'] }).some(r => r.word === 'seed'));
});

test('KWIC returns five tokens on each side, exact matches and unit boundaries', () => {
  const p = Q.newProject();
  Q.addSource(p, { text: 'zero one two three four five SEED, six seven eight nine ten eleven\n\nseed seedling' });
  const rows = Q.kwic(p, 'seed');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].before, 'one two three four five');
  assert.equal(rows[0].keyword, 'SEED,');
  assert.equal(rows[0].after, 'six seven eight nine ten');
  assert.equal(rows[1].before, ''); assert.equal(rows[1].after, 'seedling');
  assert.deepEqual(Q.kwic(p, ''), []);
  assert.deepEqual(Q.kwic(p, 'two words'), []);
});

test('hand-calculated kappa, empty reviews, built-in exclusions and disagreements', () => {
  //               llm yes   llm no
  // A yes            3         1      A yes = 4
  // A no             2         4      A no  = 6
  // llm yes = 5; llm no = 5; n = 10.
  // p_o = (3+4)/10 = .7; p_e = (.4*.5)+(.6*.5) = .5;
  // kappa = (.7-.5)/(1-.5) = .4.
  const p = Q.newProject();
  Q.addSource(p, { text: Array.from({ length: 12 }, (_, i) => `Invented unit ${i + 1}`).join('\n\n') });
  p.codes.push({ id: 'x', name: 'Access', builtin: false });
  for (let i = 1; i <= 10; i++) {
    if (i <= 4) code(p, 'u' + i, 'x'); else review(p, 'u' + i, 'A');
    if (i <= 3 || i === 5 || i === 6) code(p, 'u' + i, 'x', 'llm', 'Invented');
    else review(p, 'u' + i, 'llm');
  }
  // No llm coverage on u11; stale code on u12 is not review coverage.
  code(p, 'u11', 'x'); code(p, 'u12', 'x'); code(p, 'u12', 'deleted', 'llm');
  code(p, 'u1', 'x'); code(p, 'u2', 'c1'); code(p, 'u7', 'c2', 'llm');
  const before = JSON.stringify(p);
  const rows = Q.reliability(p);
  assert.equal(rows.length, 1);
  const row = rows[0]; assert.equal(row.n, 10);
  assert.deepEqual(row.table, { both: 3, a_only: 1, llm_only: 2, neither: 4 });
  near(row.p_o, .7); near(row.p_e, .5); near(row.kappa, .4); assert.equal(row.status, 'defined');
  const disagreements = Q.disagreements(p);
  assert.deepEqual(disagreements.map(r => r.unit_id), ['u4', 'u5', 'u6']);
  assert.deepEqual(disagreements[1].a_codes, []);
  assert.deepEqual(disagreements[1].llm_codes, ['x']);
  assert.equal(disagreements[1].llm_evidence[0].evidence, 'Invented');
  assert.equal(disagreements[0].text, 'Invented unit 4');
  Q.frequencies(p); Q.matrix(p, 'speaker'); Q.cooccurrence(p); Q.wordFrequency(p); Q.kwic(p, 'unit');
  assert.equal(JSON.stringify(p), before, 'analysis functions must be pure');
});

test('p_e = 1 gives null/undefined, both for all presence and all absence', () => {
  const p = fixture();
  p.units.forEach(u => { code(p, u.id, 'x'); code(p, u.id, 'x', 'llm'); });
  const rows = Q.reliability(p);
  rows.forEach(row => {
    assert.equal(row.p_o, 1); assert.equal(row.p_e, 1); assert.equal(row.kappa, null);
    assert.equal(row.status, 'undefined'); assert.equal(row.reason, 'p_e_equals_1');
  });
  assert.deepEqual(Q.disagreements(p), []);
});

test('no overlap is undefined; built-in assignments establish coverage without entering reliability', () => {
  const p = fixture(); code(p, 'u1', 'x');
  const row = Q.reliability(p)[0];
  assert.equal(row.n, 0); assert.equal(row.p_o, null); assert.equal(row.p_e, null);
  assert.equal(row.kappa, null); assert.equal(row.reason, 'no_overlap');
  code(p, 'u1', 'c1', 'llm');
  const overlapping = Q.reliability(p)[0];
  assert.equal(overlapping.n, 1); assert.equal(overlapping.table.a_only, 1);
  assert.equal(Q.disagreements(p).length, 1);
});
