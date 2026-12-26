const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode } = require('./helpers/load-code.js');

const ctx = loadCode();
// Code.gs runs in a vm sandbox, so its returned objects have foreign-realm
// prototypes; normalise before deep comparisons.
const deepEq = (actual, expected, msg) => assert.deepStrictEqual(structuredClone(actual), expected, msg);
const normalize = ctx.normalizeQuestionsInput_;

function validQuestion(overrides) {
  return Object.assign({
    q: 'Apakah erti Al-Fatihah?',
    options: ['a', 'b', 'c', 'd'],
    correct: 0,
    explanation: 'Pembukaan'
  }, overrides || {});
}

test('normalizeQuestionsInput_: rejects non-array input', function () {
  const r = normalize('soalan');
  assert.equal(r.ok, false);
  assert.match(r.error, /tidak sah/);
  const r2 = normalize(null);
  assert.equal(r2.ok, false);
});

test('normalizeQuestionsInput_: accepts empty array', function () {
  const r = normalize([]);
  assert.equal(r.ok, true);
  deepEq(r.questions, []);
});

test('normalizeQuestionsInput_: accepts valid question (new field names)', function () {
  const r = normalize([validQuestion()]);
  assert.equal(r.ok, true);
  assert.equal(r.questions.length, 1);
  deepEq(r.questions[0], {
    q: 'Apakah erti Al-Fatihah?',
    options: ['a', 'b', 'c', 'd'],
    correct: 0,
    explanation: 'Pembukaan'
  });
});

test('normalizeQuestionsInput_: accepts legacy sheet field names', function () {
  const r = normalize([{
    soalan: 'Soalan lama',
    pilihan_1: 'p1', pilihan_2: 'p2', pilihan_3: 'p3', pilihan_4: 'p4',
    jawapan: 2,
    keterangan: 'Keterangan lama'
  }]);
  assert.equal(r.ok, true);
  deepEq(r.questions[0], {
    q: 'Soalan lama',
    options: ['p1', 'p2', 'p3', 'p4'],
    correct: 2,
    explanation: 'Keterangan lama'
  });
});

test('normalizeQuestionsInput_: trims strings and normalises CRLF line breaks', function () {
  const r = normalize([validQuestion({
    q: '  Soalan\r\ndua\r\n  ',
    options: [' a ', 'b', 'c', 'd'],
    explanation: 'x\r\ny\r\n'
  })]);
  assert.equal(r.ok, true);
  assert.equal(r.questions[0].q, 'Soalan\ndua');
  assert.equal(r.questions[0].options[0], 'a');
  assert.equal(r.questions[0].explanation, 'x\ny');
});

test('normalizeQuestionsInput_: missing question text is an error naming the question number', function () {
  const r = normalize([validQuestion(), validQuestion({ q: '   ' })]);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Soalan 2: teks soalan diperlukan.');
});

test('normalizeQuestionsInput_: question text over 2000 chars is rejected', function () {
  const r = normalize([validQuestion({ q: 'x'.repeat(2001) })]);
  assert.equal(r.ok, false);
  assert.match(r.error, /terlalu panjang/);
});

test('normalizeQuestionsInput_: missing option is an error naming option number', function () {
  const r = normalize([validQuestion({ options: ['a', '', 'c', 'd'] })]);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Soalan 1: pilihan 2 diperlukan.');
});

test('normalizeQuestionsInput_: option over 500 chars is rejected', function () {
  const opts = ['a', 'b', 'c', 'd'];
  opts[3] = 'x'.repeat(501);
  const r = normalize([validQuestion({ options: opts })]);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Soalan 1: pilihan 4 terlalu panjang.');
});

test('normalizeQuestionsInput_: correct answer must be 0-3', function () {
  for (const bad of [-1, 4, 'x', null, undefined]) {
    const r = normalize([validQuestion({ correct: bad })]);
    assert.equal(r.ok, false, 'expected rejection for correct=' + String(bad));
    assert.match(r.error, /jawapan betul mesti 1 hingga 4/);
  }
  // string digits are accepted (parseInt)
  assert.equal(normalize([validQuestion({ correct: '2' })]).ok, true);
  // numeric floats truncate
  assert.equal(normalize([validQuestion({ correct: 2.7 })]).questions[0].correct, 2);
});

test('normalizeQuestionsInput_: explanation over 2000 chars is rejected', function () {
  const r = normalize([validQuestion({ explanation: 'x'.repeat(2001) })]);
  assert.equal(r.ok, false);
  assert.match(r.error, /keterangan terlalu panjang/);
});

test('normalizeQuestionsInput_: more than MAX_QUESTIONS is rejected up front', function () {
  const many = [];
  for (let i = 0; i <= 500; i++) many.push(validQuestion());
  const r = normalize(many);
  assert.equal(r.ok, false);
  assert.match(r.error, /melebihi had 500/);
});

test('normalizeQuestionsInput_: exactly 500 questions is accepted', function () {
  const many = [];
  for (let i = 0; i < 500; i++) many.push(validQuestion());
  assert.equal(normalize(many).ok, true);
});

test('normalizeQuestionsInput_: null/missing entry treated as empty object (rejected for missing text)', function () {
  const r = normalize([null, undefined]);
  assert.equal(r.ok, false);
});
