const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode } = require('./helpers/load-code.js');

const ctx = loadCode();
// Code.gs runs in a vm sandbox, so its returned objects have foreign-realm
// prototypes; normalise before deep comparisons.
const deepEq = (actual, expected, msg) => assert.deepStrictEqual(structuredClone(actual), expected, msg);

test('parseDetailsRaw_: LEGACY_UNVERIFIED yields empty details', function () {
  deepEq(ctx.parseDetailsRaw_('LEGACY_UNVERIFIED'), []);
});

test('parseDetailsRaw_: empty / null-ish yields empty array', function () {
  deepEq(ctx.parseDetailsRaw_(''), []);
  deepEq(ctx.parseDetailsRaw_(null), []);
  deepEq(ctx.parseDetailsRaw_(undefined), []);
});

test('parseDetailsRaw_: plain JSON array passes through', function () {
  const arr = [{ q: 0, isCorrect: true }];
  deepEq(ctx.parseDetailsRaw_(JSON.stringify(arr)), arr);
});

test('parseDetailsRaw_: object with .details array unwraps', function () {
  deepEq(ctx.parseDetailsRaw_('{"details":[1,2]}'), [1, 2]);
});

test('parseDetailsRaw_: malformed JSON or wrong shape yields empty array', function () {
  deepEq(ctx.parseDetailsRaw_('{bad json'), []);
  deepEq(ctx.parseDetailsRaw_('{"details":5}'), []);
  deepEq(ctx.parseDetailsRaw_('5'), []);
});

test('parseSnapshotQuestions_: keeps only objects that have an options array', function () {
  const raw = JSON.stringify([
    { q: 'satu', options: ['a', 'b', 'c', 'd'], correct: 0 },
    { q: 'rosak' },                        // no options -> dropped
    null,                                   // dropped
    { q: 'salah', options: 'not-array' },   // dropped
    'string entry'                          // dropped
  ]);
  const out = ctx.parseSnapshotQuestions_(raw);
  assert.equal(out.length, 1);
  assert.equal(out[0].q, 'satu');
});

test('parseSnapshotQuestions_: malformed input yields empty array', function () {
  deepEq(ctx.parseSnapshotQuestions_(''), []);
  deepEq(ctx.parseSnapshotQuestions_(null), []);
  deepEq(ctx.parseSnapshotQuestions_('{"a":1}'), []);
  deepEq(ctx.parseSnapshotQuestions_('not json'), []);
});

function makeSubmission(overrides) {
  return Object.assign({
    row: 2,
    token: 'tok-1',
    submittedAt: '2026-12-26T00:00:00.000Z',
    matric: 'A123ABC4',
    name: 'Ahmad',
    className: 'K1',
    kod: 'DQ101',
    subject: 'Ulum Quran',
    semester: 'Sem 1',
    score: 15,
    percentage: 75,
    correct: 15,
    incorrect: 5,
    time: '10m 30s',
    sessionId: 'sesi-1',
    mode: 'exam',
    detailsJson: '[]'
  }, overrides || {});
}

test('submissionSummary_: computes total and flags', function () {
  const s = ctx.submissionSummary_(makeSubmission({ detailsJson: JSON.stringify([{ q: 0 }]) }));
  assert.equal(s.total, 20);
  assert.equal(s.legacy, false);
  assert.equal(s.hasDetails, true);
  assert.equal(s.matric, 'A123ABC4');
  assert.equal(s.id, 2);
});

test('submissionSummary_: null correct/incorrect treated as zero', function () {
  const s = ctx.submissionSummary_(makeSubmission({ correct: null, incorrect: null }));
  assert.equal(s.total, 0);
});

test('submissionSummary_: LEGACY_UNVERIFIED flagged and has no details', function () {
  const s = ctx.submissionSummary_(makeSubmission({ detailsJson: 'LEGACY_UNVERIFIED' }));
  assert.equal(s.legacy, true);
  assert.equal(s.hasDetails, false);
});

test('submissionSummary_: empty details array means hasDetails false', function () {
  const s = ctx.submissionSummary_(makeSubmission({ detailsJson: '[]' }));
  assert.equal(s.hasDetails, false);
});

test('submissionSummary_: passes through all identity/score fields unchanged', function () {
  const sub = makeSubmission();
  const s = ctx.submissionSummary_(sub);
  for (const key of ['token', 'submittedAt', 'matric', 'name', 'className', 'kod',
    'subject', 'semester', 'score', 'percentage', 'correct', 'incorrect', 'time',
    'sessionId', 'mode']) {
    assert.equal(s[key], sub[key], 'field ' + key);
  }
});
