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

function editableFixture() {
  const p = Q.newProject();
  Q.addSource(p, { name: 'Invented workshop', mode: 'speakers', text: 'Mira: shared seed shelf\nTheo: a return box' });
  const code = Q.saveCode(p, { name: 'Participation', definition: 'Taking part in the invented shelf.' });
  const rating = Q.saveCode(p, { name: 'Clarity', kind: 'rating', scale_max: 4, parent_id: code.id });
  return { p, code, rating };
}
function machine(p, unit, code, value = null, extra = {}) {
  const coding = { unit_id: unit, code_id: code, coder: 'llm', value, evidence: 'shared seed shelf',
    meta: { model: 'invented-test-model', temperature: 0 }, ts: '2026-11-26T00:00:00.000Z', ...extra };
  p.codings.push(coding);
  return coding;
}

test('source and unit edits preserve IDs, recalculate words, and log before/after snapshots', () => {
  const { p } = editableFixture();
  const attrs = { setting: 'invented' };
  Q.updateSource(p, 's1', { name: 'Renamed', type: 'writeup', attrs }); attrs.setting = 'changed';
  assert.equal(p.sources[0].attrs.setting, 'invented');
  Q.updateUnit(p, 'u1', { speaker: 'Lena', text: 'new invented text here' });
  assert.equal(p.units[0].word_count, 4);
  assert.equal(p.units[0].id, 'u1');
  assert.equal(p.log.at(-1).action, 'unit.edit');
  assert.equal(p.log.at(-1).detail.before.speaker, 'Mira');
  Q.updateUnit(p, 'u1', { speaker: null, text: 'again' });
  assert.equal(p.log.at(-2).detail.after.text, 'new invented text here');
  const before = JSON.stringify(p);
  assert.throws(() => Q.updateSource(p, 's1', { name: '', type: 'writeup', attrs: {} }));
  assert.throws(() => Q.updateSource(p, 's1', { name: 'Name', type: 'writeup', attrs: [] }));
  assert.throws(() => Q.updateUnit(p, 'u1', { speaker: null, text: ' ' }));
  assert.throws(() => Q.addSource(p, { name: 3 }));
  assert.throws(() => Q.addSource(p, { attrs: { bad: false } }));
  assert.equal(JSON.stringify(p), before);
});

test('code editing enforces two levels, protected built-ins, and stable coded scales atomically', () => {
  const { p, code, rating } = editableFixture();
  Q.saveCode(p, { name: 'New name', origin: 'a_priori', include: 'Joining', exclude: 'Passing', example: 'Invented' }, code.id);
  assert.equal(code.name, 'New name');
  const before = JSON.stringify(p);
  assert.throws(() => Q.saveCode(p, { parent_id: rating.id }, code.id), /two levels/);
  assert.throws(() => Q.saveCode(p, { name: 'Third level', parent_id: rating.id }), /two levels/);
  assert.throws(() => Q.saveCode(p, { name: 'Changed' }, 'c1'), /protected/);
  assert.throws(() => Q.saveCode(p, { name: 'Bad', kind: 'rating', scale_max: 0 }));
  assert.equal(JSON.stringify(p), before);
  Q.setCoding(p, 'u1', rating.id, 3);
  const coded = JSON.stringify(p);
  assert.throws(() => Q.saveCode(p, { scale_max: 2 }, rating.id), /Remove existing codings/);
  assert.throws(() => Q.setCoding(p, 'u1', rating.id, 5), /Rating/);
  assert.throws(() => Q.setCoding(p, 'missing', rating.id, 1), /Unknown unit/);
  assert.equal(JSON.stringify(p), coded);
  Q.saveCode(p, { parent_id: null }, rating.id);
  Q.saveCode(p, { parent_id: rating.id }, code.id);
  assert.equal(code.parent_id, rating.id);
  const fresh = Q.saveCode(p, { name: 'Unique', id: 'c1', builtin: true });
  assert.notEqual(fresh.id, 'c1'); assert.equal(fresh.builtin, false);
  assert.ok(Q.validateProject(p).valid);
});

test('merge moves codings, deduplicates per coder, keeps target ratings and retains code memos', () => {
  const { p } = editableFixture();
  const from = Q.saveCode(p, { name: 'From', kind: 'rating', scale_max: 4 });
  const to = Q.saveCode(p, { name: 'To', kind: 'rating', scale_max: 4 });
  Q.setCoding(p, 'u1', from.id, 1); Q.setCoding(p, 'u1', to.id, 4);
  Q.setCoding(p, 'u2', from.id, 2);
  machine(p, 'u1', from.id, 3); machine(p, 'u2', from.id, 1); machine(p, 'u2', to.id, 4);
  Q.saveMemo(p, 'code', from.id, 'Source memo'); Q.saveMemo(p, 'code', to.id, 'Target memo');
  Q.mergeCodes(p, from.id, to.id);
  assert.ok(!p.codes.some(c => c.id === from.id));
  assert.equal(p.codings.filter(c => c.code_id === to.id).length, 4);
  assert.equal(p.codings.find(c => c.unit_id === 'u1' && c.coder === 'A').value, 4);
  assert.equal(p.codings.find(c => c.unit_id === 'u1' && c.coder === 'llm').value, 3);
  assert.equal(p.codings.find(c => c.unit_id === 'u2' && c.coder === 'llm').value, 4);
  assert.equal(p.memos.filter(m => m.target_id === to.id).length, 2);
  assert.equal(p.log.at(-1).action, 'code.merge');
  assert.equal(p.log.filter(l => l.detail.reason === 'merge_duplicate_target_wins').length, 2);
  assert.ok(Q.validateProject(p).valid);
});

test('merge preserves two-level hierarchy, promotes target children, and refuses incompatible merges', () => {
  const { p, code } = editableFixture();
  const child = Q.saveCode(p, { name: 'Child', parent_id: code.id });
  const sibling = Q.saveCode(p, { name: 'Sibling', parent_id: code.id });
  Q.mergeCodes(p, code.id, child.id);
  assert.equal(child.parent_id, null); assert.equal(sibling.parent_id, child.id);
  const other = Q.saveCode(p, { name: 'Other' });
  const nested = Q.saveCode(p, { name: 'Nested', parent_id: other.id });
  Q.mergeCodes(p, child.id, nested.id);
  assert.equal(sibling.parent_id, null);
  assert.ok(Q.validateProject(p).valid);
  const before = JSON.stringify(p);
  assert.throws(() => Q.mergeCodes(p, 'c1', other.id), /built-ins/);
  assert.throws(() => Q.mergeCodes(p, other.id, other.id));
  assert.throws(() => Q.mergeCodes(p, p.codes.find(c => c.kind === 'rating').id, other.id), /matching/);
  assert.equal(JSON.stringify(p), before);
});

test('delete code removes its codings and memos, promotes children, and logs every affected record', () => {
  const { p, code, rating } = editableFixture();
  Q.setCoding(p, 'u1', code.id); machine(p, 'u1', code.id);
  Q.saveMemo(p, 'code', code.id, 'Invented memo');
  Q.deleteCode(p, code.id);
  assert.ok(!p.codings.some(c => c.code_id === code.id));
  assert.equal(p.memos.length, 0); assert.equal(rating.parent_id, null);
  assert.equal(p.log.filter(l => l.action === 'coding.delete').length, 2);
  assert.equal(p.log.filter(l => l.action === 'memo.delete').length, 1);
  assert.equal(p.log.at(-1).action, 'code.delete');
  const before = JSON.stringify(p);
  ['c1', 'c2', 'c3'].forEach(id => assert.throws(() => Q.deleteCode(p, id), /Built-in/));
  assert.equal(JSON.stringify(p), before); assert.ok(Q.validateProject(p).valid);
});

test('accept LLM coding copies value, evidence and provenance while keeping machine record intact', () => {
  const { p, rating } = editableFixture();
  const llm = machine(p, 'u1', rating.id, 2), before = JSON.stringify(llm);
  const human = Q.acceptLLMCoding(p, 'u1', rating.id);
  assert.equal(human.coder, 'A'); assert.equal(human.value, 2);
  assert.equal(human.evidence, llm.evidence); assert.equal(human.meta.accepted_from_llm, true);
  assert.equal(human.meta.model, 'invented-test-model');
  assert.equal(JSON.stringify(llm), before); assert.notEqual(llm.meta, human.meta);
  assert.equal(p.log.at(-1).action, 'coding.accept_llm');
  const accepted = JSON.stringify(p);
  assert.throws(() => Q.acceptLLMCoding(p, 'u1', rating.id), /already/);
  assert.equal(JSON.stringify(p), accepted);
  Q.deleteCoding(p, 'u1', rating.id, 'llm');
  assert.ok(p.codings.includes(human)); assert.equal(p.codings.length, 1);
  assert.throws(() => Q.acceptLLMCoding(p, 'u1', rating.id), /not found/);
});

test('nominal coding, rating updates, memo lifecycle and source deletion log their changes', () => {
  const { p, code, rating } = editableFixture();
  Q.setCoding(p, 'u1', code.id, 99); assert.equal(p.codings[0].value, null);
  Q.setCoding(p, 'u1', rating.id, 1); Q.setCoding(p, 'u1', rating.id, 4);
  assert.equal(p.codings.length, 2); assert.equal(p.log.at(-1).action, 'coding.edit');
  const memo = Q.saveMemo(p, 'unit', 'u1', 'Initial');
  Q.saveMemo(p, 'unit', 'u1', 'Revised', memo.id); assert.equal(memo.text, 'Revised');
  assert.equal(p.log.at(-1).detail.before.text, 'Initial');
  const keep = Q.saveMemo(p, 'project', null, 'Project context');
  const disposable = Q.saveMemo(p, 'project', null, 'Temporary'); Q.deleteMemo(p, disposable.id);
  assert.throws(() => Q.saveMemo(p, 'code', 'missing', 'No'));
  assert.throws(() => Q.saveMemo(p, 'project', null, ''));
  Q.deleteSource(p, 's1');
  assert.equal(p.sources.length, 0); assert.equal(p.units.length, 0); assert.equal(p.codings.length, 0);
  assert.deepEqual(p.memos, [keep]);
  assert.equal(p.log.filter(l => l.action === 'unit.delete').length, 2);
  assert.equal(p.log.at(-1).action, 'source.delete'); assert.ok(Q.validateProject(p).valid);
});

test('unit filters combine code, coder, speaker and source without changing the project', () => {
  const { p, code } = editableFixture();
  Q.setCoding(p, 'u1', code.id); machine(p, 'u2', code.id);
  const before = JSON.stringify(p);
  assert.deepEqual(Q.filterUnits(p, { code_id: code.id }).map(u => u.id), ['u1', 'u2']);
  assert.deepEqual(Q.filterUnits(p, { code_id: code.id, coder: 'llm', speaker: 'Theo', source_id: 's1' }).map(u => u.id), ['u2']);
  assert.equal(Q.filterUnits(p, { code_id: code.id, coder: 'A', speaker: 'Theo' }).length, 0);
  assert.equal(Q.filterUnits(p, { source_id: 'missing' }).length, 0);
  assert.equal(JSON.stringify(p), before);
});

test('project JSON round-trip preserves every field, machine layers, arbitrary metadata, memos and log', () => {
  const { p, code, rating } = editableFixture();
  Q.updateSource(p, 's1', { name: 'Invented <text>', type: 'focus_group', attrs: { language: '日本語', place: 'invented' } });
  Q.setCoding(p, 'u1', code.id); machine(p, 'u1', rating.id, 4, { meta: { nested: { values: [1, 'two'] } } });
  Q.acceptLLMCoding(p, 'u1', rating.id); Q.saveMemo(p, 'project', null, 'Multi\nline memo');
  machine(p, 'u2', null, null, { meta: { reviewed: true } });
  const before = JSON.stringify(p), loaded = Q.parseProject(Q.serializeProject(p));
  assert.deepEqual(loaded, p); assert.equal(JSON.stringify(p), before);
  loaded.log[0].detail.builtin = false; assert.equal(p.log[0].detail.builtin, true);
});

test('schema validation rejects malformed collections, references, values, hierarchy and built-ins', () => {
  const { p, code, rating } = editableFixture();
  Q.setCoding(p, 'u1', rating.id, 2); Q.saveMemo(p, 'unit', 'u1', 'Invented memo');
  const cases = [
    x => { x.version = 2; }, x => { delete x.log; }, x => { x.sources = {}; },
    x => { x.units.push(null); }, x => { x.units[0].source_id = 'missing'; },
    x => { x.units[0].word_count = -1; }, x => { x.sources[0].attrs = []; },
    x => { x.sources[0].attrs = { bad: 5 }; }, x => { x.codes[0].builtin = false; },
    x => { x.codes[0].name = 'Renamed built-in'; }, x => { x.codes.push({ ...x.codes[0] }); },
    x => { x.codes.find(c => c.id === code.id).parent_id = rating.id; },
    x => { x.codings[0].value = 5; }, x => { x.codings[0].coder = 'B'; },
    x => { x.codings[0].code_id = 'stale'; }, x => { x.codings.push({ ...x.codings[0] }); },
    x => { x.codings[0].ts = 'not a time'; }, x => { x.memos[0].target_id = 'missing'; },
    x => { x.log[0].detail = []; }, x => { x.log[0].ts = ''; }
  ];
  cases.forEach((corrupt, index) => {
    const bad = JSON.parse(JSON.stringify(p)); corrupt(bad);
    assert.equal(Q.validateProject(bad).valid, false, `case ${index}`);
    assert.throws(() => Q.parseProject(JSON.stringify(bad)), undefined, `case ${index}`);
    assert.throws(() => Q.serializeProject(bad));
  });
  [null, [], 1, 'text'].forEach(bad => assert.equal(Q.validateProject(bad).valid, false));
  assert.throws(() => Q.parseProject('{'), /Invalid JSON/);
  assert.ok(Q.validateProject(p).valid);
});

const workspace = require('./dom-stub.js');

test('DOM-stub workspace smoke: demo, tabs, coding, rating, memos, filters, keyboard and download', () => {
  const ui = workspace();
  assert.match(ui.id('autosave-status').textContent, /Autosaved locally/);
  ui.id('load-demo').click();
  assert.equal(ui.saved().sources.length, 3); assert.equal(ui.saved().units.length, 23);
  ui.id('tab-code').click();
  assert.equal(ui.id('panel-code').hidden, false);
  assert.equal(ui.id('tab-code').getAttribute('aria-selected'), 'true');
  ui.findButton('code-tree', 'Apply').click();
  assert.equal(ui.saved().codings.length, 1);
  ui.id('new-code').click();
  ui.input('code-name', 'Clarity'); ui.change('code-kind', 'rating'); ui.input('code-scale', '4');
  ui.submit('code-editor');
  let rating = ui.saved().codes.find(c => c.name === 'Clarity');
  assert.equal(rating.kind, 'rating');
  const ratingRow = ui.id('code-tree').children.at(-1);
  ratingRow.querySelector('input').value = '3'; ratingRow.children[1].children.at(-1).click();
  assert.equal(ui.saved().codings.find(c => c.code_id === rating.id).value, 3);
  ui.input('memo-text', 'Invented project memo'); ui.submit('memo-form');
  assert.equal(ui.saved().memos[0].text, 'Invented project memo');
  ui.change('memo-target', 'unit'); ui.input('memo-text', 'Unit draft');
  ui.id('next-unit').click();
  const event = ui.document.emit('keydown', { target: ui.document.body, key: 'k' });
  assert.equal(event.defaultPrevented, true); assert.equal(ui.id('memo-text').value, 'Unit draft');
  const count = ui.id('unit-count').textContent;
  ui.document.emit('keydown', { target: ui.id('memo-text'), key: 'j' });
  assert.equal(ui.id('memo-text').value, 'Unit draft'); assert.equal(ui.id('unit-count').textContent, count);
  ui.change('filter-code', rating.id); assert.match(ui.id('unit-count').textContent, /^1 \/ 23/);
  ui.change('filter-coder', 'llm'); assert.match(ui.id('unit-count').textContent, /^0 \/ 23/);
  ui.id('save-project').click(); assert.equal(ui.downloads.length, 1);
  assert.match(ui.downloads[0].download, /^content-analysis-.*\.json$/); assert.equal(ui.revoked.length, 1);
  ui.change('theme', 'dark'); assert.equal(ui.document.documentElement.dataset.theme, 'dark');
  ['codesheet', 'analysis', 'export', 'sources'].forEach(tab => { ui.id('tab-' + tab).click(); assert.equal(ui.id('panel-' + tab).hidden, false); });
});

test('DOM-stub machine layer is read-only; accept and delete preserve separate layers', () => {
  const { p, rating } = editableFixture(); machine(p, 'u1', rating.id, 2);
  const ui = workspace({ storage: { 'qca.project.v1': Q.serializeProject(p) } });
  ui.id('tab-code').click(); ui.change('coder', 'llm');
  assert.ok(ui.descendants(ui.id('code-tree')).filter(n => n.tagName === 'BUTTON' && n.textContent === 'Apply').every(n => n.disabled));
  assert.match(ui.id('units').textContent, /machine/);
  const chip = ui.descendants(ui.id('units')).find(n => n.attrs.class === 'chip machine');
  assert.ok(chip);
  ui.findButton('units', 'Accept into A').click();
  assert.equal(ui.saved().codings.length, 2);
  assert.equal(ui.saved().codings.find(c => c.coder === 'A').meta.accepted_from_llm, true);
  ui.findButton('units', 'Delete machine coding').click();
  assert.deepEqual(ui.saved().codings.map(c => c.coder), ['A']);
});

test('DOM-stub file load validates before replacement, replaces autosave, and preserves history', () => {
  const ui = workspace(); ui.id('load-demo').click();
  const before = ui.storage.get('qca.project.v1');
  ui.id('load-project').files = [{ name: 'broken.json', text: '{' }]; ui.id('load-project').emit('change');
  assert.equal(ui.id('error').hidden, false); assert.equal(ui.storage.get('qca.project.v1'), before);
  const { p } = editableFixture(); Q.saveMemo(p, 'project', null, 'File wins');
  ui.id('load-project').files = [{ name: 'saved.json', text: Q.serializeProject(p) }]; ui.id('load-project').emit('change');
  assert.equal(ui.id('confirmation').hidden, false); assert.equal(ui.saved().sources.length, 3);
  ui.id('confirm-action').click(); assert.deepEqual(ui.saved(), p);
  assert.match(ui.id('status').textContent, /replaces the local autosave/);
  const restored = workspace({ storage: { 'qca.project.v1': ui.storage.get('qca.project.v1') } });
  assert.deepEqual(restored.saved(), p); assert.match(restored.id('status').textContent, /Restored/);
});

test('DOM-stub file picker, source edits and in-page deletion work without browser dialogs', () => {
  const ui = workspace();
  ui.id('file').files = [{ name: 'invented.vtt', text: sample('focus-group.vtt') }]; ui.id('file').emit('change');
  assert.equal(ui.id('mode').value, 'vtt'); ui.submit('import-form');
  assert.equal(ui.saved().units.length, 15);
  ui.findButton('source-list', 'Edit').click(); ui.input('edit-source-name', 'Edited source');
  ui.input('edit-source-attrs', 'setting=invented library\nphase=pilot'); ui.submit('source-editor');
  assert.equal(ui.saved().sources[0].attrs.phase, 'pilot');
  ui.findButton('source-list', 'Delete').click(); assert.equal(ui.saved().sources.length, 1);
  ui.id('cancel-action').click(); assert.equal(ui.saved().sources.length, 1);
  ui.findButton('source-list', 'Delete').click(); ui.id('confirm-action').click();
  assert.equal(ui.saved().sources.length, 0); assert.equal(ui.saved().units.length, 0);
});

test('DOM-stub storage failures remain visible while workspace edits still work', () => {
  const ui = workspace({ storageFails: true });
  assert.match(ui.id('autosave-status').textContent, /unavailable or invalid/);
  ui.id('load-demo').click();
  assert.equal(ui.id('source-list').children.length, 3);
  assert.match(ui.id('autosave-status').textContent, /unavailable/);
  ui.id('save-project').click(); assert.equal(ui.downloads.length, 1);
});

// M3: invented exchange fixtures and independent CSV decoding for round-trip assertions.
function exchangeFixture() {
  const p = Q.newProject();
  Q.addSource(p, { name: 'Invented, "shelf"', type: 'fieldnote', mode: 'speakers',
    text: 'Mira: one two three four\nTheo: five six\nMira: seven eight nine ten' });
  Q.addSource(p, { name: 'Invented write-up', type: 'writeup', text: 'eleven twelve' });
  const nominal = Q.saveCode(p, { name: 'Access, "open"', definition: 'An invented\nexample' });
  const rating = Q.saveCode(p, { name: 'Clarity', kind: 'rating', scale_max: 4 });
  Q.setCoding(p, 'u1', nominal.id, null); Q.setCoding(p, 'u1', rating.id, 3);
  Q.setCoding(p, 'u2', p.codes[0].id, null);
  return { p, nominal, rating };
}
function llmLine(unit, code, changes = {}) {
  return { unit_id: unit, code_id: code, coder: 'llm', value: null, evidence: '',
    meta: { model: 'invented-model', codebook_version: 'old-version' }, ts: '2026-11-26T00:00:00.000Z', ...changes };
}
function jsonl(lines) { return lines.map(line => JSON.stringify(line)).join('\n') + '\n'; }
function readCSV(text) {
  assert.equal(text[0], '\uFEFF');
  let rows = [], row = [], field = '', quoted = false;
  for (let i = 1; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ',') { row.push(field); field = ''; }
    else if (!quoted && c === '\r' && text[i+1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += c;
  }
  assert.equal(quoted, false); assert.equal(field, ''); assert.equal(row.length, 0);
  return rows;
}

test('CSV uses UTF-8 BOM, RFC 4180 escaping and CRLF; Unicode and multiline cells round-trip', () => {
  const rows = [['plain', 'with,comma', 'say "hello"', 'one\r\ntwo', '', null, '日本語'], [0, 1, false, ['a', 'b']]];
  const text = Q.csv(rows);
  assert.ok(text.startsWith('\uFEFFplain,"with,comma","say ""hello""","one\r\ntwo",,,日本語\r\n'));
  assert.deepEqual(readCSV(text), [['plain','with,comma','say "hello"','one\r\ntwo','','','日本語'], ['0','1','false','["a","b"]']]);
  assert.deepEqual(rows[1][3], ['a','b']);
});

test('codesheet includes source metadata, built-ins, nominal zeros and rating blanks per coder', () => {
  const { p, nominal, rating } = exchangeFixture();
  const before = JSON.stringify(p);
  const a = Q.codesheet(p, 'A');
  assert.deepEqual(a[0], { unit_id:'u1', source:'Invented, "shelf"', source_type:'fieldnote', speaker:'Mira', word_count:4, values:[0,0,0,1,3] });
  assert.deepEqual(a[1].values, [1,0,0,0,'']);
  assert.equal(a[3].speaker, null);
  assert.deepEqual(Q.codesheet(p, 'llm')[0].values, [0,0,0,0,'']);
  const sheet = readCSV(Q.exportCSVs(p, 'A').codesheet);
  assert.equal(sheet.length, 5); assert.equal(sheet[0].length, 10);
  assert.equal(sheet[0][8], nominal.id + ': ' + nominal.name); assert.equal(sheet[0][9], rating.id + ': Clarity');
  assert.equal(JSON.stringify(p), before); assert.throws(() => Q.codesheet(p, 'B'), /Invalid coder/);
});

test('exchange fixture has exact frequency, matrix rate and co-occurrence denominators', () => {
  const { p, nominal, rating } = exchangeFixture();
  const f = Q.frequencies(p).find(r => r.code_id === nominal.id && r.coder === 'A');
  assert.equal(f.units_coded, 1); assert.equal(f.total_units, 4); assert.equal(f.total_words, 12);
  near(f.share, .25); near(f.rate_per_1000_words, 1000 / 12);
  const speaker = Q.matrix(p, 'speaker').find(r => r.code_id === nominal.id && r.coder === 'A' && r.group === 'Mira');
  assert.equal(speaker.total_words, 8); near(speaker.rate_per_1000_words, 125);
  const source = Q.matrix(p, 'source_type').find(r => r.code_id === nominal.id && r.coder === 'A' && r.group === 'fieldnote');
  assert.equal(source.total_words, 10); near(source.rate_per_1000_words, 100);
  const pairs = Q.cooccurrence(p).filter(r => r.code_a === nominal.id && r.code_b === rating.id);
  assert.deepEqual(pairs.map(r => [r.coder,r.units_coded]), [['A',1],['llm',0]]);
  near(pairs[0].rate_per_1000_words, 1000/12);
});

test('SHA-256 fallback matches published vectors and independent UTF-8 and multi-block hashes', () => {
  assert.equal(Q.sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(Q.sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const { createHash } = require('node:crypto');
  ['a'.repeat(1000), '日本語 café 🌱', '\ud800', 'x'.repeat(56), 'x'.repeat(64)].forEach(s => {
    assert.equal(Q.sha256(s), createHash('sha256').update(s).digest('hex'));
  });
});

test('units JSONL exports only the blind six-field contract and honors filters', () => {
  const { p } = exchangeFixture();
  p.codings[0].evidence = 'HUMAN-CODE-ONLY';
  const before = JSON.stringify(p), text = Q.exportUnitsJSONL(p);
  const rows = text.trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 4); assert.ok(text.endsWith('\n')); assert.ok(!text.includes('HUMAN-CODE-ONLY'));
  assert.deepEqual(Object.keys(rows[0]), ['unit_id','source_id','source_type','speaker','text','word_count']);
  assert.deepEqual(rows[0], { unit_id:'u1',source_id:'s1',source_type:'fieldnote',speaker:'Mira',text:'one two three four',word_count:4 });
  assert.equal(Q.exportUnitsJSONL(p, { speaker:'Mira' }).trim().split('\n').length, 2);
  assert.equal(Q.exportUnitsJSONL(p, { source_id:'absent' }), '');
  assert.equal(JSON.stringify(p), before);
});

test('codebook JSON excludes built-ins and hashes sorted-key compact UTF-8 canonical codes only', () => {
  const { p } = exchangeFixture();
  const stamp = '2026-11-26T00:00:00.000Z', before = JSON.stringify(p);
  const book = Q.exportCodebook(p, stamp);
  assert.deepEqual(Object.keys(book), ['codebook_version','exported_at','codes']);
  assert.equal(book.exported_at, stamp); assert.equal(book.codes.length, 2);
  assert.deepEqual(Object.keys(book.codes[0]), ['id','name','parent_id','kind','scale_max','definition','include','exclude','example']);
  assert.equal(Q.canonicalJSON({ z:1,a:{ y:2,b:3 } }), '{"a":{"b":3,"y":2},"z":1}');
  const independentlySorted = book.codes.map(c => Object.fromEntries(Object.entries(c).sort(([a],[b]) => a < b ? -1 : 1)));
  const expected = require('node:crypto').createHash('sha256').update(JSON.stringify(independentlySorted)).digest('hex').slice(0,12);
  assert.equal(book.codebook_version, expected);
  assert.equal(Q.exportCodebook(p, '2027-01-01T00:00:00Z').codebook_version, expected);
  Q.setCoding(p, 'u3', p.codes[0].id, null);
  assert.equal(Q.exportCodebook(p).codebook_version, expected);
  p.codes.at(-1).definition = 'Changed definition';
  assert.notEqual(Q.exportCodebook(p).codebook_version, expected);
  assert.notEqual(JSON.stringify(p), before);
});

test('LLM preview validates every line, counts adds/replacements and reasons without mutation', () => {
  const { p, nominal, rating } = exchangeFixture();
  const current = Q.exportCodebook(p).codebook_version;
  const lines = [llmLine('u1',nominal.id,{ meta:{ model:'demo',codebook_version:current } }),
    llmLine('u2',null,{ meta:{ reviewed:true } }),
    llmLine('absent',nominal.id), llmLine('u1','missing'), llmLine('u1',nominal.id,{ coder:'A' }),
    llmLine('u1',rating.id,{ value:5 }), llmLine('u1',rating.id,{ value:2.5 }),
    llmLine('u1',rating.id,{ value:2 }), llmLine('u1',nominal.id), llmLine('u1',null),
    llmLine('u3',nominal.id,{ value:1 }), llmLine('u3',nominal.id,{ evidence:42 }),
    llmLine('u3',nominal.id,{ ts:'invalid' }), llmLine('u3',nominal.id,{ meta:[] })];
  const before = JSON.stringify(p), preview = Q.previewLLMImport(p, '\uFEFF'+jsonl(lines)+'{bad}\n[]\n\n');
  assert.equal(preview.added, 3); assert.equal(preview.replaced, 0); assert.equal(preview.skipped.length, 13);
  assert.deepEqual(preview.skipped.map(r => r.line), [3,4,5,6,7,9,10,11,12,13,14,15,16]);
  ['Unknown unit_id','Unknown code_id','coder must be llm','Rating value','Duplicate','Empty review','Nominal value','evidence','timestamp','meta','Invalid JSON','Expected an object'].forEach(reason => {
    assert.ok(preview.skipped.some(s => s.reason.includes(reason)), reason);
  });
  assert.ok(preview.warnings.some(w => w.includes('Codebook version mismatch')));
  assert.equal(JSON.stringify(p), before);
  Q.applyLLMImport(p, preview);
  assert.ok(Q.validateProject(p).valid);
  const next = Q.previewLLMImport(p, jsonl([llmLine('u1',nominal.id,{ evidence:'one' })]));
  assert.equal(next.replaced, 1); assert.equal(next.added, 0);
});

test('LLM import preserves A and unrelated machine records, logs provenance, and rejects stale previews', () => {
  const { p, nominal, rating } = exchangeFixture();
  const human = JSON.stringify(p.codings), version = Q.exportCodebook(p).codebook_version;
  const first = Q.previewLLMImport(p, jsonl([llmLine('u1',nominal.id,{ evidence:'one',meta:{ model:'demo-a',codebook_version:version } }),llmLine('u2',null,{ meta:{ reviewed:true } })]));
  Q.applyLLMImport(p, first);
  assert.equal(JSON.stringify(p.codings.filter(c => c.coder === 'A')), human);
  const stale = Q.previewLLMImport(p, jsonl([llmLine('u1',rating.id,{ value:2 })]));
  Q.setCoding(p, 'u4', p.codes[0].id, null);
  const before = JSON.stringify(p);
  assert.throws(() => Q.applyLLMImport(p, stale), /Project changed/); assert.equal(JSON.stringify(p), before);
  const second = Q.previewLLMImport(p, jsonl([llmLine('u1',nominal.id,{ evidence:'two',meta:{ model:'demo-b',codebook_version:version } }),llmLine('u1',null,{ meta:{ reviewed:true } })]));
  assert.equal(second.replaced, 1); assert.equal(second.added, 1);
  assert.ok(second.warnings.some(w => w.includes('does not remove')));
  // The commit revalidates original text and ignores tampered preview entries.
  second.entries[0].coding.coder = 'A';
  Q.applyLLMImport(p, second);
  assert.equal(p.codings.find(c => c.coder === 'llm' && c.code_id === nominal.id).evidence, 'two');
  assert.ok(p.codings.some(c => c.unit_id === 'u2' && c.coder === 'llm' && c.code_id === null));
  assert.equal(JSON.stringify(p.codings.filter(c => c.coder === 'A' && c.unit_id !== 'u4')), human);
  const log = p.log.at(-1);
  assert.equal(log.action, 'llm.import'); assert.equal(log.detail.added, 1); assert.equal(log.detail.replaced, 1);
  assert.deepEqual(log.detail.models, ['demo-b']); assert.deepEqual(log.detail.codebook_versions, [version]);
});

test('stopwords are normalized, project-persistent and logged only when changed', () => {
  const { p } = exchangeFixture(); const count = p.log.length;
  Q.setStopwords(p, ['One','two,','one','']);
  assert.deepEqual(p.settings.stopwords, ['one','two']); assert.equal(p.log.length, count+1);
  assert.equal(p.log.at(-1).action, 'settings.stopwords.edit');
  assert.ok(!Q.wordFrequency(p,{ stopwords:p.settings.stopwords }).some(r => ['one','two'].includes(r.word)));
  Q.setStopwords(p, ['one','two']); assert.equal(p.log.length, count+1);
  assert.deepEqual(Q.parseProject(Q.serializeProject(p)).settings, p.settings);
  Q.setStopwords(p, []); assert.ok(Q.wordFrequency(p,{ stopwords:p.settings.stopwords }).some(r => r.word === 'one'));
  for (const settings of [null, [], { stopwords:'bad' }, { stopwords:[2] }]) {
    const bad = { ...p, settings }; assert.equal(Q.validateProject(bad).valid, false);
  }
});

test('demo end to end: import, human code, blind exchange, machine preview/commit, reliability and every CSV', () => {
  const p = Q.newProject();
  for (const [file,type,mode] of [['fieldnote.txt','fieldnote','paragraphs'],['writeup.md','writeup','speakers'],['focus-group.vtt','focus_group','vtt']]) {
    Q.addSource(p, { name:file,type,mode,text:sample(file) });
  }
  assert.equal(p.units.length, 23);
  const c = Q.saveCode(p, { name:'Invented participation' });
  Q.setCoding(p,'u1',c.id,null); Q.setCoding(p,'u2',c.id,null);
  Q.setCoding(p,'u3',p.codes[0].id,null); Q.setCoding(p,'u4',p.codes[0].id,null);
  const book = Q.exportCodebook(p);
  const input = Q.exportUnitsJSONL(p).trim().split('\n').map(JSON.parse);
  assert.equal(input.length,23);
  const lines = ['u1','u2','u3','u4'].map((u,i) => llmLine(u,i===0||i===2?c.id:null,{ evidence:i===0||i===2?p.units[i].text.split(/\s/)[0]:'',meta:{ model:'simulated',codebook_version:book.codebook_version,...(i===1||i===3?{reviewed:true}:{}) } }));
  Q.applyLLMImport(p,Q.previewLLMImport(p,jsonl(lines)));
  const rel = Q.reliability(p)[0];
  assert.equal(rel.n,4); assert.deepEqual(rel.table,{ both:1,a_only:1,llm_only:1,neither:1 });
  near(rel.p_o,.5); near(rel.p_e,.5); near(rel.kappa,0);
  assert.deepEqual(Q.disagreements(p).map(r=>r.unit_id),['u2','u3']);
  const all = Q.exportCSVs(p, 'llm');
  assert.deepEqual(Object.keys(all),['codebook','codesheet','frequencies','matrix','cooccurrence','reliability','disagreements']);
  for (const [name,text] of Object.entries(all)) {
    const rows = readCSV(text); assert.ok(rows.length >= 2,name); assert.ok(rows.every(r=>r.length===rows[0].length), name);
  }
  assert.equal(readCSV(all.codesheet).length,24);
  assert.equal(readCSV(all.frequencies).length,9);
  assert.equal(readCSV(all.reliability)[1][9],'0');
  assert.equal(readCSV(all.disagreements).length,3);
  assert.deepEqual(Q.parseProject(Q.serializeProject(p)),p);
});

test('CSV reliability spells undefined for no overlap and p_e = 1', () => {
  const { p,nominal } = exchangeFixture();
  let rows = readCSV(Q.exportCSVs(p).reliability);
  assert.deepEqual(rows[1].slice(7,10),['undefined','undefined','undefined']);
  Q.applyLLMImport(p,Q.previewLLMImport(p,jsonl([llmLine('u1',nominal.id)])));
  rows = readCSV(Q.exportCSVs(p).reliability);
  assert.deepEqual(rows[1].slice(7,10),['1','1','undefined']);
});

test('DOM-stub reports show coder/filter tables, matrices, saved stopwords and five-word KWIC', () => {
  const { p,nominal } = exchangeFixture();
  const ui = workspace({ storage:{ 'qca.project.v1':Q.serializeProject(p) } });
  ui.id('tab-codesheet').click();
  assert.match(ui.id('codesheet-table').textContent,/Access/); assert.match(ui.id('sheet-context').textContent,/4 \/ 4 units/);
  ui.change('sheet-coder','llm'); assert.match(ui.id('sheet-context').textContent,/machine/);
  ui.id('tab-code').click(); ui.change('filter-code',nominal.id);
  ui.id('tab-codesheet').click(); ui.change('sheet-scope','filtered');
  assert.match(ui.id('sheet-context').textContent,/1 \/ 4 units/);
  ui.id('tab-analysis').click(); assert.match(ui.id('analysis-context').textContent,/1 \/ 4 units/);
  ui.change('analysis-scope','all'); ui.change('analysis-coder','A'); ui.change('matrix-measure','rate_per_1000_words');
  assert.match(ui.id('speaker-matrix').textContent,/125/); assert.match(ui.id('type-matrix').textContent,/100/);
  assert.match(ui.id('reliability-table').textContent,/undefined/);
  ui.input('stopwords','one two three'); ui.submit('stopwords-form');
  assert.deepEqual(ui.saved().settings.stopwords,['one','two','three']);
  assert.equal(ui.saved().log.at(-1).action,'settings.stopwords.edit');
  ui.input('kwic-query','four'); ui.submit('kwic-form');
  assert.match(ui.id('kwic-table').textContent,/one two three/);
});

test('DOM-stub LLM import requires preview, skips invalid/A lines, warns, commits and jumps from disagreement', () => {
  const { p,nominal } = exchangeFixture();
  const ui = workspace({ storage:{ 'qca.project.v1':Q.serializeProject(p) } });
  ui.id('tab-export').click();
  const before = JSON.stringify(ui.saved().codings);
  ui.input('llm-text',jsonl([llmLine('u1',null,{ meta:{reviewed:true,model:'demo',codebook_version:'old'} }), llmLine('u2',nominal.id),llmLine('u3',nominal.id,{ coder:'A' })]));
  ui.submit('llm-preview-form');
  assert.match(ui.id('llm-summary').textContent,/2 added · 0 replaced · 1 skipped/);
  assert.match(ui.id('llm-warnings').textContent,/mismatch/); assert.match(ui.id('llm-preview-table').textContent,/coder must be llm/);
  assert.equal(JSON.stringify(ui.saved().codings),before);
  ui.id('llm-commit').click();
  assert.equal(ui.saved().codings.filter(c=>c.coder==='llm').length,2); assert.equal(ui.saved().codings.filter(c=>c.coder==='A').length,3);
  assert.equal(ui.saved().log.at(-1).action,'llm.import'); assert.equal(ui.id('llm-preview').hidden,true);
  ui.id('tab-analysis').click(); assert.match(ui.id('disagreements-table').textContent,/one two three four/);
  ui.findButton('disagreements-table','u1').click(); assert.equal(ui.id('panel-code').hidden,false);
  ui.id('tab-export').click(); ui.submit('llm-preview-form'); ui.input('llm-text','');
  assert.equal(ui.id('llm-preview').hidden,true); assert.equal(ui.id('llm-commit').disabled,true);
  for (const name of ['codebook','codesheet','frequencies','matrix','cooccurrence','reliability','disagreements']) ui.findButton('csv-downloads','Download '+name+'.csv').click();
  ui.id('export-units').click(); ui.id('export-codebook').click();
  assert.deepEqual(ui.downloads.map(d=>d.download),['codebook.csv','codesheet.csv','frequencies.csv','matrix.csv','cooccurrence.csv','reliability.csv','disagreements.csv','units.jsonl','codebook.json']);
});

test('DOM-stub download payloads are BOM CSV, filtered blind JSONL and canonical codebook JSON', async () => {
  const { p,nominal } = exchangeFixture();
  const ui = workspace({ storage:{ 'qca.project.v1':Q.serializeProject(p) } });
  ui.id('tab-code').click(); ui.change('filter-code',nominal.id); ui.id('tab-export').click();
  ui.change('export-scope','filtered'); ui.change('export-coder','A');
  ui.findButton('csv-downloads','Download codesheet.csv').click();
  const first = ui.downloads.at(-1);
  assert.equal(first.blob.type,'text/csv;charset=utf-8');
  assert.deepEqual([...new Uint8Array(await first.blob.arrayBuffer()).slice(0,3)],[0xef,0xbb,0xbf]);
  // Blob.text strips the UTF-8 BOM; restore it for our strict CSV decoder.
  const sheet = readCSV('\uFEFF'+await first.blob.text());
  assert.equal(sheet.length,2); assert.equal(sheet[1][0],'u1'); assert.equal(sheet[1].at(-2),'1');
  ui.change('units-export-scope','filtered'); ui.id('export-units').click();
  let units = (await ui.downloads.at(-1).blob.text()).trim().split('\n').map(JSON.parse);
  assert.equal(units.length,1); assert.equal(units[0].unit_id,'u1'); assert.equal(Object.keys(units[0]).length,6);
  ui.change('units-export-scope','all'); ui.id('export-units').click();
  units = (await ui.downloads.at(-1).blob.text()).trim().split('\n').map(JSON.parse); assert.equal(units.length,4);
  ui.id('export-codebook').click(); const book = JSON.parse(await ui.downloads.at(-1).blob.text());
  assert.equal(book.codebook_version,Q.exportCodebook(p).codebook_version); assert.equal(book.codes.length,2);
});

test('DOM-stub file import preview, cancellation and stale preview protect the workspace', () => {
  const { p,nominal } = exchangeFixture();
  const ui = workspace({ storage:{ 'qca.project.v1':Q.serializeProject(p) } });
  ui.id('tab-export').click();
  ui.id('llm-file').files = [{ name:'codings_llm.jsonl',text:jsonl([llmLine('u1',nominal.id)]) }];
  ui.id('llm-file').emit('change'); assert.equal(ui.id('llm-preview').hidden,true);
  ui.submit('llm-preview-form'); ui.id('llm-cancel').click(); assert.equal(ui.saved().codings.length,3);
  ui.submit('llm-preview-form'); ui.id('tab-code').click(); ui.findButton('code-tree','Apply').click();
  const before = JSON.stringify(ui.saved());
  ui.id('tab-export').click(); ui.id('llm-commit').click();
  assert.match(ui.id('error').textContent,/Project changed/); assert.equal(JSON.stringify(ui.saved()),before);
  ui.submit('llm-preview-form'); ui.id('llm-commit').click(); assert.equal(ui.saved().codings.filter(c=>c.coder==='llm').length,1);
});

test('codebook import round-trip remaps fresh IDs and parents without mutating either input', () => {
  const a = Q.newProject(), b = Q.newProject();
  const parent = Q.saveCode(a, { name: 'Context', definition: 'Invented setting' });
  Q.saveCode(a, { name: 'Access', parent_id: parent.id, definition: 'Invented access', include: 'Entry', exclude: 'Exit', example: 'The gate opens', origin: 'emergent', kind: 'rating', scale_max: 4 });
  const book = Q.exportCodebook(a); book.codes.reverse();
  const before = JSON.stringify(b), sourceBefore = JSON.stringify(book);
  const plan = Q.planCodebookImport(b, book);
  const imported = Q.applyCodebookImport(b, plan, '2026-11-30T00:00:00Z');
  assert.equal(JSON.stringify(b), before); assert.equal(JSON.stringify(book), sourceBefore);
  function shape(p) {
    return p.codes.filter(c => !c.builtin).map(c => ({ name: c.name, parent: p.codes.find(v => v.id === c.parent_id)?.name || null,
      definition: c.definition, include: c.include, exclude: c.exclude, example: c.example, kind: c.kind, scale_max: c.scale_max })).sort((x,y) => x.name.localeCompare(y.name));
  }
  assert.deepEqual(shape(imported), shape(a));
  assert.ok(imported.codes.filter(c => !c.builtin).every(c => !book.codes.some(v => v.id === c.id) && c.origin === 'a_priori'));
  assert.deepEqual(plan.counts, { added: 2, updated: 0, unchanged: 0, skipped: 0 });
  assert.ok(Q.validateProject(imported).valid);
  assert.equal(imported.log.length, b.log.length + 1);
  assert.equal(imported.log.at(-1).action, 'codebook.import');
  assert.equal(imported.log.at(-1).ts, '2026-11-30T00:00:00Z');
  assert.equal(imported.log.at(-1).detail.codebook_version, book.codebook_version);
  assert.equal(imported.log.at(-1).detail.added, 2);
});

test('codebook merge matches normalized names within matched parents and preserves origin and codings', () => {
  const { p, code } = editableFixture();
  Q.setCoding(p, 'u1', code.id);
  const parent = Q.saveCode(p, { name: 'Setting' });
  const child = Q.saveCode(p, { name: code.name, parent_id: parent.id, definition: 'Separate meaning' });
  const before = JSON.stringify(p), codings = JSON.stringify(p.codings);
  const book = { codebook_version: 'invented-version', codes: [
    { id: 'remote', name: '  ' + code.name.toUpperCase() + '  ', definition: 'Revised', origin: 'a_priori' },
    { id: 'remote-parent', name: 'SETTING' },
    { id: 'remote-child', name: code.name, parent_id: 'remote-parent', definition: 'Child revised' },
    { id: 'new', name: 'Emergent idea', origin: 'emergent' }
  ] };
  const plan = Q.planCodebookImport(p, book);
  const result = Q.applyCodebookImport(p, plan);
  assert.equal(JSON.stringify(p), before); assert.equal(JSON.stringify(result.codings), codings);
  assert.equal(result.codes.find(c => c.id === code.id).definition, 'Revised');
  assert.equal(result.codes.find(c => c.id === code.id).origin, code.origin);
  assert.equal(result.codes.find(c => c.id === code.id).name, code.name);
  assert.equal(result.codes.find(c => c.id === child.id).definition, 'Child revised');
  assert.equal(result.codes.find(c => c.name === 'Emergent idea').origin, 'emergent');
  assert.deepEqual(plan.entries.find(e => e.code?.id === code.id).fields, ['definition']);
  assert.equal(plan.counts.added, 1); assert.equal(plan.counts.updated, 2); assert.equal(plan.counts.unchanged, 1);
});

test('codebook import skips builtin names and their descendants and protects coded kinds and scales', () => {
  const { p, code, rating } = editableFixture();
  Q.setCoding(p, 'u1', code.id); Q.setCoding(p, 'u2', rating.id, 2);
  const builtin = JSON.stringify(p.codes.filter(c => c.builtin)), codings = JSON.stringify(p.codings);
  const plan = Q.planCodebookImport(p, { codes: [
    { id: 'builtin', name: ' GOOD QUOTE ', definition: 'Must not change' },
    { name: 'Skipped child', parent_id: 'builtin' },
    { id: 'coded-parent', name: code.name, definition: 'Still updated', kind: 'rating', scale_max: 7 },
    { name: rating.name, parent_id: 'coded-parent', kind: 'rating', scale_max: 9 }
  ] });
  const result = Q.applyCodebookImport(p, plan);
  assert.equal(JSON.stringify(result.codes.filter(c => c.builtin)), builtin);
  assert.equal(JSON.stringify(result.codings), codings);
  assert.equal(result.codes.find(c => c.id === code.id).kind, code.kind);
  assert.equal(result.codes.find(c => c.id === code.id).definition, 'Still updated');
  assert.equal(result.codes.find(c => c.id === rating.id).scale_max, rating.scale_max);
  assert.equal(plan.warnings.length, 2); assert.equal(plan.counts.skipped, 2);
  assert.equal(plan.counts.updated, 1); assert.equal(plan.counts.unchanged, 1);
});

test('codebook imports reject invalid structures atomically and ambiguous existing siblings', () => {
  const p = Q.newProject(), before = JSON.stringify(p);
  const invalid = [null, [], {}, { codes: {} }, { codes: [null] }, { codes: [{ name: ' ' }] },
    { codes: [{ name: 'A', kind: 'other' }] }, { codes: [{ name: 'A', kind: 'rating', scale_max: 1 }] },
    { codes: [{ name: 'A', kind: 'rating', scale_max: 2.5 }] }, { codes: [{ name: 'A', kind: 'rating' }] }, { codes: [{ name: 'A', definition: {} }] },
    { codes: [{ name: 'A', origin: 'unknown' }] }, { codes: [{ name: 'A', parent_id: 'missing' }] },
    { codes: [{ id: 'x', name: 'A' }, { id: 'x', name: 'B' }] },
    { codes: [{ name: 'A' }, { name: ' a ' }] },
    { codes: [{ id: 'x', name: 'A', parent_id: 'x' }] },
    { codes: [{ id: 'x', name: 'A', parent_id: 'y' }, { id: 'y', name: 'B', parent_id: 'x' }] },
    { codes: [{ id: 'x', name: 'A' }, { id: 'y', name: 'B', parent_id: 'x' }, { name: 'C', parent_id: 'y' }] },
    { codes: [{ name: 'Valid first' }, { name: 'Invalid later', include: false }] }, p];
  invalid.forEach((book, index) => assert.throws(() => Q.planCodebookImport(p, book), undefined, `case ${index}`));
  assert.equal(JSON.stringify(p), before);
  Q.saveCode(p, { name: 'Duplicate' }); Q.saveCode(p, { name: 'duplicate' });
  assert.throws(() => Q.planCodebookImport(p, { codes: [{ name: 'Duplicate' }] }), /Ambiguous/);
});

test('codebook apply revalidates source, ignores edited preview entries and rejects stale plans', () => {
  const p = Q.newProject(), book = { codes: [{ name: 'Idea' }] };
  let plan = Q.planCodebookImport(p, book);
  plan.entries[0].code.name = 'Tampered'; plan.counts.added = 99;
  const result = Q.applyCodebookImport(p, plan);
  assert.ok(result.codes.some(c => c.name === 'Idea')); assert.equal(result.log.at(-1).detail.added, 1);
  plan.source.codes[0].kind = 'bad'; assert.throws(() => Q.applyCodebookImport(p, plan), /kind/);
  plan = Q.planCodebookImport(p, book); Q.saveCode(p, { name: 'Changed' });
  assert.throws(() => Q.applyCodebookImport(p, plan), /Project changed/);
  const fixture = editableFixture(); plan = Q.planCodebookImport(fixture.p, book);
  Q.setCoding(fixture.p, 'u1', fixture.code.id);
  assert.throws(() => Q.applyCodebookImport(fixture.p, plan), /Project changed/);
});

test('DOM-stub codebook picker previews, cancels, applies, autosaves and rejects stale or invalid files', () => {
  const ui = workspace();
  ui.id('tab-export').click();
  function choose(text, name = 'codebook.json') { ui.id('codebook-file').files = [{ name, text }]; ui.id('codebook-file').emit('change'); }
  const original = JSON.stringify(ui.saved()), text = JSON.stringify({ codes: [{ name: '<Invented idea>', definition: 'Example' }] });
  choose(text); assert.equal(ui.id('codebook-preview').hidden, false);
  assert.match(ui.id('codebook-summary').textContent, /1 added/);
  assert.match(ui.id('codebook-preview-table').textContent, /<Invented idea>/);
  assert.equal(JSON.stringify(ui.saved()), original);
  ui.id('codebook-cancel').click(); assert.equal(ui.id('codebook-preview').hidden, true);
  assert.equal(JSON.stringify(ui.saved()), original);
  choose('{'); assert.match(ui.id('error').textContent, /Codebook not imported/);
  choose(text, 'codebook.csv'); assert.match(ui.id('error').textContent, /Choose a codebook.json/);
  choose(text); ui.id('codebook-apply').click();
  assert.equal(ui.id('codebook-preview').hidden, true);
  assert.ok(ui.saved().codes.some(c => c.name === '<Invented idea>'));
  assert.equal(ui.saved().log.at(-1).action, 'codebook.import');
  choose(text); assert.match(ui.id('codebook-summary').textContent, /1 unchanged/);
  ui.id('new-code').click(); ui.input('code-name', 'Another idea'); ui.submit('code-editor');
  const before = JSON.stringify(ui.saved()); ui.id('codebook-apply').click();
  assert.match(ui.id('error').textContent, /Project changed/); assert.equal(JSON.stringify(ui.saved()), before);
});

test('uncoded matched codes can change kind and scale, and applying twice is unchanged', () => {
  const p = Q.newProject(), c = Q.saveCode(p, { name: 'Strength', origin: 'emergent' });
  const book = { codes: [{ name: 'strength', kind: 'rating', scale_max: 3, include: 'Invented criterion' }] };
  const plan = Q.planCodebookImport(p, book), result = Q.applyCodebookImport(p, plan);
  assert.deepEqual(plan.entries[0].fields, ['include', 'kind', 'scale_max']);
  assert.equal(result.codes.find(v => v.id === c.id).kind, 'rating');
  assert.equal(result.codes.find(v => v.id === c.id).scale_max, 3);
  assert.equal(result.codes.find(v => v.id === c.id).origin, 'emergent');
  const repeated = Q.planCodebookImport(result, book);
  assert.deepEqual(repeated.counts, { added: 0, updated: 0, unchanged: 1, skipped: 0 });
  assert.equal(Q.applyCodebookImport(result, repeated).log.at(-1).detail.unchanged, 1);
  assert.ok(Q.validateProject(result).valid);
});
