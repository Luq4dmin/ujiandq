/**
 * submitAttempt_ — the full grading flow, run against the REAL Code.gs with
 * an in-memory spreadsheet mock (tests/helpers/sheet-mock.js). Covers
 * validation/ordering of errors, scoring math, answer grading, roster
 * identity, exam-vs-practice disclosure, sheet side effects, the submit
 * grace window, and lock release.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadCodeWithSheets } = require('./helpers/sheet-mock');

const NOW = Date.parse('2026-06-01T02:00:00.000Z');
const MIN = 60 * 1000;
const SUBMIT_GRACE_MS = 2 * MIN; // mirrored from Code.gs

const ATTEMPT_HEADERS = ['token', 'matric', 'start', 'expires', 'orderJson', 'used', 'score', 'session_id'];
const SUBMISSION_HEADERS = ['submittedAt', 'token', 'matric', 'name', 'className', 'kod', 'subject', 'semester', 'score', 'percentage', 'correct', 'incorrect', 'time', 'detailsJson', 'session_id', 'mode'];

// Three questions, correct answers at index 2, 0, 3.
const QUESTION_ROWS = [
  ['soalan', 'pilihan_a', 'pilihan_b', 'pilihan_c', 'pilihan_d', 'jawapan_betul', 'penjelasan'],
  ['Soalan satu?', 'a', 'b', 'c', 'd', 3, 'Sebab satu'],
  ['Soalan dua?', 'a', 'b', 'c', 'd', 1, ''],
  ['Soalan tiga?', 'a', 'b', 'c', 'd', 4, 'Sebab tiga']
];

function buildWorld(opts) {
  opts = opts || {};
  const mode = opts.mode || 'practice';
  const attempt = opts.attempt || {};
  const attemptRow = [
    attempt.token !== undefined ? attempt.token : 'tok-abc',
    attempt.matric !== undefined ? attempt.matric : '123456',
    attempt.start !== undefined ? attempt.start : new Date(NOW - 65 * 1000).toISOString(),
    attempt.expires !== undefined ? attempt.expires : new Date(NOW + 10 * MIN).toISOString(),
    attempt.order !== undefined ? attempt.order : '',
    attempt.used !== undefined ? attempt.used : '',
    attempt.score !== undefined ? attempt.score : '',
    attempt.sessionId !== undefined ? attempt.sessionId : 'sesi-1'
  ];
  const sheets = {
    Settings: [
      ['key', 'value'],
      ['active_session_id', opts.activeSessionId !== undefined ? opts.activeSessionId : 'sesi-1']
    ],
    Config: [
      ['kod', 'subjek', 'semester', 'mode', 'max_time', 'total_min', 'arahan'],
      ['KBT3013', 'Sistem Pengesahan', 'Sem 1', mode, '60', '30', '']
    ],
    Soalan: opts.noQuestions ? [['soalan', 'pilihan_a', 'pilihan_b', 'pilihan_c', 'pilihan_d', 'jawapan_betul', 'penjelasan']] : QUESTION_ROWS,
    Roster: [
      ['matric', 'name', 'class', 'code', 'active'],
      ['123456', 'Ali Bin Abu', 'Kelas A', 'AB123', 'aktif']
    ],
    Attempts: [ATTEMPT_HEADERS, attemptRow],
    Submissions: [SUBMISSION_HEADERS]
  };
  const world = loadCodeWithSheets(sheets);
  world.ctx.__setNow(NOW);
  world.sheets = sheets;
  return world;
}

function submit(world, payload) {
  return JSON.parse(JSON.stringify(world.ctx.submitAttempt_(payload || { token: 'tok-abc', matric: '123456', answers: [] })));
}

function submissionRows(world) {
  const sh = world.ss.getSheetByName('Submissions');
  return sh.getRange(2, 1, sh.getLastRow() - 1, SUBMISSION_HEADERS.length).getValues();
}

test('rejects when token is missing (before touching any sheet)', () => {
  const world = buildWorld();
  const res = submit(world, { token: '', matric: '123456' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Token percubaan diperlukan.');
  assert.equal(world.lock.waits, 0, 'lock must not be taken for input validation');
});

test('rejects when matric is missing', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-abc', matric: '' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Nombor matrik diperlukan.');
  assert.equal(world.lock.waits, 0);
});

test('rejects unknown token and still releases the lock', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-tak-ada', matric: '123456' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Token percubaan tidak sah.');
  assert.equal(world.lock.waits, 1);
  assert.equal(world.lock.releases, 1, 'finally block must release the lock');
});

test('rejects when token belongs to a different matric', () => {
  const world = buildWorld({ attempt: { matric: '654321' } });
  const res = submit(world, { token: 'tok-abc', matric: '123456' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Token bukan milik matrik ini.');
  assert.equal(world.lock.releases, 1);
});

test('matric match is case-insensitive and trims whitespace', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-abc', matric: ' 123456 ', answers: [] });
  assert.equal(res.ok, true);
});

test('rejects an attempt that was already submitted (used=TRUE)', () => {
  const world = buildWorld({ attempt: { used: 'TRUE' } });
  const res = submit(world);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Percubaan ini telah dihantar.');
});

test('accepts legacy used values "ya" and "1" as submitted', () => {
  ['ya', '1', 'yes'].forEach(function (v) {
    const world = buildWorld({ attempt: { used: v } });
    assert.equal(submit(world).error, 'Percubaan ini telah dihantar.', 'used=' + v);
  });
});

test('rejects an attempt from an archived/other session', () => {
  const world = buildWorld({ attempt: { sessionId: 'sesi-2' } });
  const res = submit(world);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Sesi percubaan ini telah diarkibkan.');
});

test('rejects when the Soalan tab has no valid questions', () => {
  const world = buildWorld({ noQuestions: true });
  const res = submit(world);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Tiada soalan sah ditemui dalam tab Soalan.');
});

test('rejects when expires is in the past beyond the 2-minute grace', () => {
  const world = buildWorld({ attempt: { expires: new Date(NOW - SUBMIT_GRACE_MS - 1000).toISOString() } });
  const res = submit(world);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Masa percubaan telah tamat.');
});

test('still accepts within the 2-minute grace window after expires', () => {
  // Expired 90s ago — inside the grace period, must still grade.
  const world = buildWorld({ attempt: { expires: new Date(NOW - 90 * 1000).toISOString() } });
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [{ q: 0, selected: 2 }, { q: 1, selected: 0 }, { q: 2, selected: 3 }] });
  assert.equal(res.ok, true);
});

test('practice mode: grades all three questions, returns details, updates both sheets', () => {
  const world = buildWorld();
  // Q1 correct (2), Q2 wrong (picked 1; key is 0), Q3 unanswered (null).
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [{ q: 0, selected: 2 }, { q: 1, selected: 1 }] });

  assert.equal(res.ok, true);
  assert.equal(res.score, 6.7); // round(1 * 20 / 3 * 10) / 10
  assert.equal(res.percentage, 33);
  assert.equal(res.correct, 1);
  assert.equal(res.incorrect, 2);
  assert.equal(res.total, 3);
  assert.equal(res.time, '1m 5s'); // start = NOW - 65s
  assert.equal(res.mode, 'practice');
  assert.ok(Array.isArray(res.details) && res.details.length === 3);
  assert.deepEqual(res.details[0], { q: 0, question: 'Soalan satu?', options: ['a', 'b', 'c', 'd'], selected: 2, correct: 2, isCorrect: true, explanation: 'Sebab satu' });
  assert.equal(res.details[1].isCorrect, false);
  assert.equal(res.details[1].selected, 1);
  assert.equal(res.details[2].selected, null, 'unanswered question is null, not 0');
  assert.equal(res.details[2].isCorrect, false);

  // Attempts tab: used=TRUE, score written to the correct row/columns.
  const att = world.ss.getSheetByName('Attempts');
  const usedCell = att.getRange(2, 6, 1, 2).getValues()[0];
  assert.equal(usedCell[0], true);
  assert.equal(usedCell[1], 6.7);

  // Submissions tab: exactly one new row with all 16 columns.
  const rows = submissionRows(world);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row[0], new Date(NOW).toISOString());
  assert.equal(row[1], 'tok-abc');
  assert.equal(row[2], '123456');
  assert.equal(row[3], 'Ali Bin Abu', 'name comes from roster');
  assert.equal(row[4], 'Kelas A', 'class comes from roster');
  assert.equal(row[5], 'KBT3013');
  assert.equal(row[6], 'Sistem Pengesahan');
  assert.equal(row[7], 'Sem 1');
  assert.equal(row[8], 6.7);
  assert.equal(row[9], 33);
  assert.equal(row[10], 1);
  assert.equal(row[11], 2);
  assert.equal(row[12], '1m 5s');
  assert.equal(JSON.parse(row[13]).length, 3, 'detailsJson parses to 3 entries');
  assert.equal(row[14], 'sesi-1');
  assert.equal(row[15], 'practice');
});

test('perfect score: 3/3 gives 20 marks and 100%', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [{ q: 0, selected: 2 }, { q: 1, selected: 0 }, { q: 2, selected: 3 }] });
  assert.equal(res.score, 20);
  assert.equal(res.percentage, 100);
  assert.equal(res.incorrect, 0);
});

test('score math: 2/3 rounds to 13.3 with 67%', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [{ q: 0, selected: 2 }, { q: 1, selected: 1 }, { q: 2, selected: 3 }] });
  assert.equal(res.correct, 2);
  assert.equal(res.score, 13.3);
  assert.equal(res.percentage, 67);
});

test('exam mode: mode=exam in response, answer key NOT revealed, mode stored in Submissions', () => {
  const world = buildWorld({ mode: 'exam' });
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [{ q: 0, selected: 2 }, { q: 1, selected: 1 }, { q: 2, selected: 3 }] });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'exam');
  assert.equal(res.score, 13.3);
  assert.equal(res.details, undefined, 'exam mode must not leak the answer key');
  const rows = submissionRows(world);
  assert.equal(rows[0][15], 'exam');
});

test('identity comes from roster; unknown matric falls back to payload, formula-injection safe', () => {
  const world = buildWorld({ attempt: { matric: '999999' } });
  const res = submit(world, { token: 'tok-abc', matric: '999999', name: '=cmd|calc', className: 'Kelas Z', answers: [] });
  assert.equal(res.ok, true);
  const row = submissionRows(world)[0];
  assert.equal(row[2], '999999');
  assert.equal(row[3], "'=cmd|calc", 'safeCell_ prefixes formula-like strings');
  assert.equal(row[4], 'Kelas Z');
});

test('invalid attempt.start yields 0m 0s instead of NaN', () => {
  const world = buildWorld({ attempt: { start: 'bukan-tarikh' } });
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [] });
  assert.equal(res.ok, true);
  assert.equal(res.time, '0m 0s');
  assert.equal(submissionRows(world)[0][12], '0m 0s');
});

test('answers given as legacy "q:selected" comma string are graded the same', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: '0:2,1:0,2:3' });
  assert.equal(res.ok, true);
  assert.equal(res.correct, 3);
  assert.equal(res.score, 20);
});

test('second submission of the same token is rejected (state persisted to mock sheet)', () => {
  const world = buildWorld();
  const first = submit(world, { token: 'tok-abc', matric: '123456', answers: [] });
  assert.equal(first.ok, true);
  const second = submit(world, { token: 'tok-abc', matric: '123456', answers: [] });
  assert.equal(second.ok, false);
  assert.equal(second.error, 'Percubaan ini telah dihantar.');
  assert.equal(submissionRows(world).length, 1, 'no duplicate submission row');
});

test('active session falls back to last active Sesi row when Settings is empty', () => {
  const world = buildWorld({ activeSessionId: '' });
  // Settings.active_session_id empty → getActiveSession_ scans Sesi rows; none
  // exist, so it returns the default sesi-1, which matches the attempt row.
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [] });
  assert.equal(res.ok, true);
  assert.equal(submissionRows(world)[0][14], 'sesi-1');
});

test('malformed answer indices are ignored, not counted as correct', () => {
  const world = buildWorld();
  const res = submit(world, { token: 'tok-abc', matric: '123456', answers: [{ q: 'x', selected: 2 }, { q: 5, selected: 2 }, { q: 0, selected: 9 }] });
  assert.equal(res.ok, true);
  assert.equal(res.correct, 0, 'q:5 is out of range; q:0 selected 9 is wrong');
  assert.equal(res.score, 0);
  assert.equal(res.percentage, 0);
});
