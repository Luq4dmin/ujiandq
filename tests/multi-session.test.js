/**
 * Multi-session exams — codes, isolation, and the legacy fallback, run
 * against the REAL Code.gs with the in-memory spreadsheet mock.
 *
 * Covers: session access codes resolving to independent papers (questions,
 * timing, mode), concurrent attempts across sessions, session-scoped resume
 * and grading, archived-session guards, admin session/code management,
 * per-session question snapshots and config, the UI session list, and the
 * access_code migration.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadCodeWithSheets } = require('./helpers/sheet-mock');

const NOW = Date.parse('2026-06-01T02:00:00.000Z');
const MIN = 60 * 1000;

const SESSION_HEADERS = [
  'id', 'nama', 'status', 'created_at', 'archived_at',
  'kod', 'subjek', 'semester', 'mode', 'max_time', 'total_min', 'arahan',
  'questions_json', 'attempt_count', 'submission_count', 'access_code'
];
const ATTEMPT_HEADERS = ['token', 'matric', 'start', 'expires', 'orderJson', 'used', 'score', 'session_id'];
const SUBMISSION_HEADERS = ['submittedAt', 'token', 'matric', 'name', 'className', 'kod', 'subjek', 'semester', 'score', 'percentage', 'correct', 'incorrect', 'time', 'detailsJson', 'session_id', 'mode'];

// Legacy global question set (Soalan tab): 3 questions, keys 2, 0, 3.
const QUESTION_ROWS = [
  ['soalan', 'pilihan_a', 'pilihan_b', 'pilihan_c', 'pilihan_d', 'jawapan_betul', 'penjelasan'],
  ['Soalan satu?', 'a', 'b', 'c', 'd', 3, 'Sebab satu'],
  ['Soalan dua?', 'a', 'b', 'c', 'd', 1, ''],
  ['Soalan tiga?', 'a', 'b', 'c', 'd', 4, 'Sebab tiga']
];

// Session 2's own paper (snapshot): 2 questions, keys 1 and 0.
const SESI2_QUESTIONS = [
  { q: 'B1?', options: ['a', 'b', 'c', 'd'], correct: 1, explanation: '' },
  { q: 'B2?', options: ['a', 'b', 'c', 'd'], correct: 0, explanation: '' }
];

function sesiRow(over) {
  const base = {
    id: 'sesi-x', name: 'Sesi', status: 'aktif', createdAt: '2026-05-01T00:00:00.000Z',
    archivedAt: '', kod: '', subjek: '', semester: '', mode: '', maxTime: '',
    totalMin: '', arahan: '', questionsJson: '', attemptCount: 0, submissionCount: 0,
    accessCode: ''
  };
  Object.assign(base, over);
  return SESSION_HEADERS.map(function (h) {
    const v = base[h === 'nama' ? 'name' : h === 'created_at' ? 'createdAt' :
      h === 'archived_at' ? 'archivedAt' : h === 'max_time' ? 'maxTime' :
      h === 'total_min' ? 'totalMin' : h === 'questions_json' ? 'questionsJson' :
      h === 'attempt_count' ? 'attemptCount' : h === 'submission_count' ? 'submissionCount' :
      h === 'access_code' ? 'accessCode' : h];
    return v === undefined ? '' : v;
  });
}

function buildWorld(opts) {
  opts = opts || {};
  const sheets = {
    Settings: [
      ['key', 'value'],
      ['active_session_id', opts.activeSessionId !== undefined ? opts.activeSessionId : 'sesi-1'],
      ['access_code', opts.globalCode !== undefined ? opts.globalCode : 'GLOBAL1'],
      ['code_mode', 'shared']
    ],
    Config: [
      ['kod', 'subjek', 'semester', 'mode', 'max_time', 'total_min', 'arahan'],
      ['KBT3013', 'Sistem Pengesahan', 'Sem 1', 'practice', '60', '30', '']
    ],
    Soalan: QUESTION_ROWS.slice(),
    Roster: [
      ['matric', 'name', 'class', 'code', 'active'],
      ['123456', 'Ali Bin Abu', 'Kelas A', 'AB123', 'ya'],
      ['654321', 'Balqis Binti', 'Kelas A', 'AB124', 'ya']
    ],
    Sesi: [(opts.sesiHeader || SESSION_HEADERS)].concat(opts.sesiRows !== undefined ? opts.sesiRows : [
      sesiRow({
        id: 'sesi-1', name: 'Sesi Utama', kod: 'KBT3013', subjek: 'Sistem Pengesahan',
        semester: 'Sem 1', mode: 'practice', maxTime: 60, totalMin: 30,
        accessCode: 'AAAA11'
      }),
      sesiRow({
        id: 'sesi-2', name: 'Kelas B', kod: 'KBT9999', subjek: 'Ujian Kelas B',
        semester: 'Sem 1', mode: 'exam', maxTime: 90, totalMin: 20,
        questionsJson: JSON.stringify(SESI2_QUESTIONS), accessCode: 'CLASSB'
      })
    ]),
    Attempts: [ATTEMPT_HEADERS],
    Submissions: [SUBMISSION_HEADERS]
  };
  const world = loadCodeWithSheets(sheets);
  world.ctx.__setNow(NOW);
  let uuidN = 0;
  world.ctx.Utilities = {
    getUuid: function () { return 'uuid-' + (++uuidN); },
    sleep: function () {}
  };
  // In-memory Script Properties so admin sessions can be seeded.
  const store = {};
  world.ctx.PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return store[k] == null ? null : store[k]; },
        setProperty: function (k, v) { store[k] = String(v); },
        getProperties: function () { return Object.assign({}, store); }
      };
    }
  };
  store.ADMIN_SESSIONS = JSON.stringify({ 'tok-admin': { exp: NOW + 60 * MIN, created: NOW } });
  world.sheets = sheets;
  return world;
}

function call(world, fn, data) {
  return JSON.parse(JSON.stringify(world.ctx[fn](data || {})));
}

function adminCall(world, fn, data) {
  return call(world, fn, Object.assign({ token: 'tok-admin' }, data || {}));
}

function attemptRows(world) {
  const sh = world.ss.getSheetByName('Attempts');
  return sh.getRange(2, 1, sh.getLastRow() - 1, ATTEMPT_HEADERS.length).getValues();
}

function submissionRows(world) {
  const sh = world.ss.getSheetByName('Submissions');
  return sh.getRange(2, 1, sh.getLastRow() - 1, SUBMISSION_HEADERS.length).getValues();
}

function sesiCell(world, id, col) {
  const sh = world.ss.getSheetByName('Sesi');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 16).getValues();
  const found = rows.filter(function (r) { return r[0] === id; })[0];
  assert.ok(found, 'session row ' + id + ' must exist');
  return found[col - 1];
}

function settingValue(world, key) {
  const sh = world.ss.getSheetByName('Settings');
  const rows = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 2).getValues();
  const found = rows.filter(function (r) { return String(r[0]).trim() === key; })[0];
  return found ? found[1] : undefined;
}

const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

/* ---------------------------- student flow ------------------------------- */

test('session code (case-insensitive) starts that session\'s own paper, timing and mode', () => {
  const world = buildWorld();
  const res = call(world, 'startAttempt_', { matric: '123456', code: 'classb' });
  assert.equal(res.ok, true);
  assert.equal(res.sessionId, 'sesi-2');
  assert.equal(res.sessionName, 'Kelas B');
  assert.equal(res.mode, 'exam');
  assert.equal(res.config.kod, 'KBT9999');
  assert.equal(res.config.subjek, 'Ujian Kelas B');
  assert.equal(res.config.totalMin, 20);
  assert.equal(res.config.mode, 'exam');
  assert.equal(res.questions.length, 2, 'only session 2\'s own questions');
  assert.equal(res.questions[0].q, 'B1?');
  assert.equal(res.questions[0].correct, undefined, 'exam mode strips the answer key');
  assert.equal(Date.parse(res.expires), NOW + 20 * MIN, 'expires uses the session\'s own total_min');
  const rows = attemptRows(world);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][7], 'sesi-2', 'attempt is linked to its session');
});

test('legacy global access code still starts the primary session with Soalan-tab questions', () => {
  const world = buildWorld();
  const res = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  assert.equal(res.ok, true);
  assert.equal(res.sessionId, 'sesi-1');
  assert.equal(res.mode, 'practice');
  assert.equal(res.config.kod, 'KBT3013');
  assert.equal(res.questions.length, 3, 'global Soalan tab questions');
  assert.equal(res.questions[0].correct, 2, 'practice mode keeps the answer key');
});

test('primary session code from the Sesi tab works like the global code', () => {
  const world = buildWorld();
  const res = call(world, 'startAttempt_', { matric: '123456', code: 'aaaa11' });
  assert.equal(res.ok, true);
  assert.equal(res.sessionId, 'sesi-1');
});

test('unknown code falls through to the legacy shared-code check and fails', () => {
  const world = buildWorld();
  const res = call(world, 'startAttempt_', { matric: '123456', code: 'WRONG9' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Kod akses tidak sah.');
});

test('archived sessions no longer resolve via their code', () => {
  const rows = [
    sesiRow({ id: 'sesi-1', name: 'Sesi Utama', accessCode: 'AAAA11' }),
    sesiRow({ id: 'sesi-2', name: 'Kelas B', status: 'arkib', questionsJson: JSON.stringify(SESI2_QUESTIONS), accessCode: 'CLASSB' })
  ];
  const world = buildWorld({ sesiRows: rows });
  const res = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Kod akses tidak sah.', 'falls back to the legacy path and fails');
});

test('two students hold concurrent open attempts in different sessions', () => {
  const world = buildWorld();
  const a = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  const b = call(world, 'startAttempt_', { matric: '654321', code: 'CLASSB' });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  const rows = attemptRows(world);
  assert.equal(rows.length, 2);
  assert.equal(rows.filter(function (r) { return r[7] === 'sesi-1'; }).length, 1);
  assert.equal(rows.filter(function (r) { return r[7] === 'sesi-2'; }).length, 1);
});

test('the same matric can hold one open attempt per session', () => {
  const world = buildWorld();
  const a = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  const b = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.notEqual(a.token, b.token);
  assert.equal(attemptRows(world).length, 2);
});

test('resume is session-scoped: repeating a session resumes, another session starts fresh', () => {
  const world = buildWorld();
  const first = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  const again = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  assert.equal(again.resumed, true);
  assert.equal(again.token, first.token);
  const other = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(other.resumed, false, 'different session is not a resume');
  assert.notEqual(other.token, first.token);
});

test('submit grades against the attempt\'s own session (session 2 snapshot, exam mode)', () => {
  const world = buildWorld();
  const start = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(start.ok, true);
  // Q1 key is 1 (answer correctly), Q2 key is 0 (picked 2, wrong).
  const res = call(world, 'submitAttempt_', {
    token: start.token, matric: '123456', answers: [{ q: 0, selected: 1 }, { q: 1, selected: 2 }]
  });
  assert.equal(res.ok, true);
  assert.equal(res.total, 2, 'session 2 has its own question count');
  assert.equal(res.correct, 1);
  assert.equal(res.score, 10, '1/2 of 20 marks');
  assert.equal(res.percentage, 50);
  assert.equal(res.mode, 'exam');
  assert.equal(res.details, undefined, 'exam mode does not reveal the key');
  const rows = submissionRows(world);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][14], 'sesi-2');
  assert.equal(rows[0][6], 'Ujian Kelas B', 'subject comes from the session config');
  assert.equal(rows[0][15], 'exam');
});

test('a session with an intentionally empty snapshot rejects with its own message', () => {
  const rows = [
    sesiRow({ id: 'sesi-1', name: 'Sesi Utama', accessCode: 'AAAA11' }),
    sesiRow({ id: 'sesi-2', name: 'Kelas B', accessCode: 'CLASSB', questionsJson: '[]' })
  ];
  const world = buildWorld({ sesiRows: rows });
  const res = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Tiada soalan ditemui untuk sesi ini. Sila hubungi pensyarah anda.');
});

test('submit rejects attempts of an archived session', () => {
  const world = buildWorld();
  // Manually plant an attempt in a session that is then archived.
  world.ss.getSheetByName('Sesi').appendRow(
    sesiRow({ id: 'sesi-3', name: 'Kelas C', kod: 'KBT7777', totalMin: 30, accessCode: 'CLASSC' })
  );
  world.ss.getSheetByName('Attempts').appendRow([
    'tok-c', '123456', new Date(NOW - MIN).toISOString(),
    new Date(NOW + MIN).toISOString(), '', false, '', 'sesi-3'
  ]);
  // Archive sesi-3 (status column 3).
  const sh = world.ss.getSheetByName('Sesi');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  const idx = rows.map(function (r, i) { return r[0] === 'sesi-3' ? i : -1; }).filter(function (i) { return i >= 0; })[0];
  sh.getRange(idx + 2, 3).setValue('arkib');
  const res = call(world, 'submitAttempt_', { token: 'tok-c', matric: '123456', answers: [] });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Sesi percubaan ini telah diarkibkan.');
});

/* ------------------------- admin session management ---------------------- */

test('adminCreateSession_ generates a unique code and starts with an empty paper', () => {
  const world = buildWorld();
  const res = adminCall(world, 'adminCreateSession_', { name: 'Kelas D' });
  assert.equal(res.ok, true);
  assert.equal(res.session.status, 'aktif');
  assert.equal(res.session.name, 'Kelas D');
  assert.match(res.accessCode, CODE_RE);
  assert.equal(res.session.accessCode, res.accessCode);
  assert.equal(res.session.questionCount, 0, 'new sessions start with no questions');
  assert.equal(sesiCell(world, res.sessionId, 16), res.accessCode);
});

test('adminCreateSession_ accepts a custom code but rejects taken or invalid ones', () => {
  const world = buildWorld();
  const taken = adminCall(world, 'adminCreateSession_', { name: 'X', accessCode: 'CLASSB' });
  assert.equal(taken.ok, false);
  assert.equal(taken.code, 'CODE_TAKEN');
  const short = adminCall(world, 'adminCreateSession_', { name: 'X', accessCode: 'abc' });
  assert.equal(short.ok, false);
  assert.equal(short.code, 'CODE_INVALID');
  const custom = adminCall(world, 'adminCreateSession_', { name: 'Kelas E', accessCode: 'examx' });
  assert.equal(custom.ok, true);
  assert.equal(custom.accessCode, 'EXAMX', 'codes are normalized to uppercase');
  const clash = adminCall(world, 'adminCreateSession_', { name: 'Kelas F', accessCode: 'examx' });
  assert.equal(clash.code, 'CODE_TAKEN', 'uniqueness enforced across sessions');
});

test('adminCreateSession_ requires admin auth', () => {
  const world = buildWorld();
  const res = call(world, 'adminCreateSession_', { name: 'Hacked' });
  assert.equal(res.ok, false);
});

test('adminSaveSession_ renames and manages access codes', () => {
  const world = buildWorld();
  const renamed = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', name: 'Kelas B Alpha' });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.session.name, 'Kelas B Alpha');
  assert.equal(renamed.accessCode, 'CLASSB', 'code unchanged when the field is omitted');

  const changed = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', accessCode: 'NEWCOD' });
  assert.equal(changed.ok, true);
  assert.equal(changed.accessCode, 'NEWCOD');
  assert.equal(sesiCell(world, 'sesi-2', 16), 'NEWCOD');

  const sameOwn = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', accessCode: 'newcod' });
  assert.equal(sameOwn.ok, true, 'keeping your own code is allowed');

  const clash = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', accessCode: 'AAAA11' });
  assert.equal(clash.ok, false);
  assert.equal(clash.code, 'CODE_TAKEN');

  const cleared = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', accessCode: '' });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.accessCode, '');
  assert.equal(sesiCell(world, 'sesi-2', 16), '');

  const missing = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-99', accessCode: 'ZZZZ9' });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'Sesi tidak ditemui.');
});

test('adminSaveQuestions_ writes only the session snapshot; the Soalan tab stays intact', () => {
  const world = buildWorld();
  const res = adminCall(world, 'adminSaveQuestions_', {
    sessionId: 'sesi-2',
    questions: [{ q: 'Baharu?', options: ['a', 'b', 'c', 'd'], correct: 2, explanation: '' }]
  });
  assert.equal(res.ok, true);
  assert.equal(res.questionCount, 1);
  assert.equal(res.sessionId, 'sesi-2');
  // Session 2 snapshot replaced; global tab untouched.
  const snap = JSON.parse(sesiCell(world, 'sesi-2', 13));
  assert.equal(snap.length, 1);
  assert.equal(snap[0].q, 'Baharu?');
  assert.equal(world.ss.getSheetByName('Soalan').getLastRow(), QUESTION_ROWS.length, 'Soalan tab unchanged');
  // Reads route back to the right source.
  const g = adminCall(world, 'adminGetQuestions_', { sessionId: 'sesi-2' });
  assert.equal(g.questions[0].q, 'Baharu?');
  const p = adminCall(world, 'adminGetQuestions_', {});
  assert.equal(p.sessionId, 'sesi-1');
  assert.equal(p.questionCount, 3, 'primary falls back to the Soalan tab');
});

test('adminSaveQuestions_ refuses while the session has open attempts', () => {
  const world = buildWorld();
  call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  const res = adminCall(world, 'adminSaveQuestions_', {
    sessionId: 'sesi-2',
    questions: [{ q: 'Baharu?', options: ['a', 'b', 'c', 'd'], correct: 2, explanation: '' }]
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'ACTIVE_ATTEMPTS');
});

test('adminSaveConfig_ for a non-primary session does not touch the global Config tab', () => {
  const world = buildWorld();
  const res = adminCall(world, 'adminSaveConfig_', {
    sessionId: 'sesi-2',
    config: { kod: 'KBT0001', subjek: 'Paper B', semester: 'Sem 2', mode: 'exam', max_time: 90, total_min: 45, arahan: '' }
  });
  assert.equal(res.ok, true);
  assert.equal(sesiCell(world, 'sesi-2', 6), 'KBT0001');
  assert.equal(sesiCell(world, 'sesi-2', 11), 45);
  assert.equal(world.ss.getSheetByName('Config').getRange(2, 1).getValue(), 'KBT3013', 'global tab untouched');
  // Timing change is visible to that session only.
  const start = call(world, 'startAttempt_', { matric: '654321', code: 'CLASSB' });
  assert.equal(start.config.totalMin, 45);
  assert.equal(start.config.mode, 'exam');
});

test('adminSaveConfig_ for the primary session mirrors to the global Config tab', () => {
  const world = buildWorld();
  const res = adminCall(world, 'adminSaveConfig_', {
    sessionId: 'sesi-1',
    config: { kod: 'KBT5555', subjek: 'Baru', semester: 'Sem 1', mode: 'practice', max_time: 60, total_min: 25, arahan: '' }
  });
  assert.equal(res.ok, true);
  assert.equal(world.ss.getSheetByName('Config').getRange(2, 1).getValue(), 'KBT5555');
  assert.equal(sesiCell(world, 'sesi-1', 6), 'KBT5555');
});

test('adminBootstrap_ exposes the session list plus the primary session', () => {
  const world = buildWorld();
  const res = adminCall(world, 'adminBootstrap_', {});
  assert.equal(res.ok, true);
  assert.equal(res.primarySession.id, 'sesi-1');
  const ids = res.sessions.map(function (s) { return s.id; });
  assert.deepEqual(ids, ['sesi-1', 'sesi-2'], 'both aktif; same createdAt keeps sheet order');
  const byId = {};
  res.sessions.forEach(function (s) { byId[s.id] = s; });
  assert.equal(byId['sesi-1'].status, 'Utama', 'primary is labelled Utama');
  assert.equal(byId['sesi-2'].status, 'Aktif');
  assert.equal(byId['sesi-2'].accessCode, 'CLASSB');
  assert.equal(byId['sesi-1'].questionCount, 3);
  assert.equal(byId['sesi-2'].questionCount, 2);
});

test('sessionListForUi_ sorts active sessions first and labels the primary', () => {
  const rows = [
    sesiRow({ id: 'sesi-2', name: 'Kelas B', status: 'arkib', createdAt: '2026-05-09T00:00:00.000Z', accessCode: 'CLASSB' }),
    sesiRow({ id: 'sesi-1', name: 'Sesi Utama', createdAt: '2026-05-01T00:00:00.000Z', accessCode: 'AAAA11' }),
    sesiRow({ id: 'sesi-3', name: 'Kelas C', createdAt: '2026-05-05T00:00:00.000Z', accessCode: 'CLASSC' })
  ];
  const world = buildWorld({ sesiRows: rows });
  // JSON round-trip: the sandbox realm's arrays fail cross-realm deepEqual.
  const list = JSON.parse(JSON.stringify(world.ctx.sessionListForUi_()));
  const ids = list.sessions.map(function (s) { return s.id; });
  assert.deepEqual(ids, ['sesi-3', 'sesi-1', 'sesi-2'], 'aktif first, newest first, arkib last');
  const byId = {};
  list.sessions.forEach(function (s) { byId[s.id] = s; });
  assert.equal(byId['sesi-1'].status, 'Utama', 'primary keeps its label wherever it sorts');
  assert.equal(byId['sesi-3'].status, 'Aktif');
  assert.equal(byId['sesi-2'].status, 'Arkib');
  assert.equal(list.primary.id, 'sesi-1', 'primary is surfaced separately for the picker');
});

test('sessionListForUi_ exposes each session’s own paper config', () => {
  const rows = [
    sesiRow({
      id: 'sesi-1', name: 'Sesi Utama', createdAt: '2026-05-01T00:00:00.000Z',
      mode: 'exam', maxTime: 90, totalMin: 45,
      kod: 'MAT101', subjek: 'Matematik', semester: '2026/2027', arahan: 'Arahan A'
    }),
    sesiRow({ id: 'sesi-2', name: 'Kelas B', createdAt: '2026-05-02T00:00:00.000Z', mode: 'practice', maxTime: 30, totalMin: 20 })
  ];
  const world = buildWorld({ sesiRows: rows });
  const list = JSON.parse(JSON.stringify(world.ctx.sessionListForUi_()));
  const byId = {};
  list.sessions.forEach(function (s) { byId[s.id] = s; });
  assert.equal(byId['sesi-1'].config.mode, 'exam');
  assert.equal(byId['sesi-1'].config.max_time, 90);
  assert.equal(byId['sesi-1'].config.total_min, 45);
  assert.equal(byId['sesi-1'].config.subjek, 'Matematik');
  assert.equal(byId['sesi-1'].config.arahan, 'Arahan A');
  assert.equal(byId['sesi-2'].config.mode, 'practice');
  assert.equal(byId['sesi-2'].config.max_time, 30);
  assert.equal(byId['sesi-2'].config.total_min, 20);
  assert.equal(byId['sesi-2'].config.subjek, '', 'empty fields stay empty, not invented');
});

test('publicConfigAction_ reports the number of active sessions', () => {
  const world = buildWorld();
  const res = call(world, 'publicConfigAction_', {});
  assert.equal(res.ok, true);
  assert.equal(res.activeSessions, 2);
  assert.equal(res.questionCount, 3, 'primary session questions');
});

/* -------------------------------- migration ------------------------------ */

test('ensureSessionAccessCodes_ backfills unique codes on a legacy Sesi tab', () => {
  // Simulate a pre-migration tab: no access_code column at all.
  const world = buildWorld({
    sesiHeader: SESSION_HEADERS.slice(0, 15),
    sesiRows: [
      sesiRow({ id: 'sesi-1', name: 'Sesi Utama' }).slice(0, 15),
      sesiRow({ id: 'sesi-2', name: 'Kelas B' }).slice(0, 15)
    ]
  });
  world.ctx.ensureSessionAccessCodes_(world.ss);
  const rows = world.ctx.readSessions_();
  assert.equal(rows.length, 2);
  rows.forEach(function (s) {
    assert.match(s.accessCode, CODE_RE, 'code generated for ' + s.id);
  });
  assert.notEqual(rows[0].accessCode, rows[1].accessCode, 'codes are unique');
  // Idempotent: a second run changes nothing.
  const before = rows.map(function (s) { return s.accessCode; });
  world.ctx.ensureSessionAccessCodes_(world.ss);
  const after = world.ctx.readSessions_().map(function (s) { return s.accessCode; });
  assert.deepEqual(after, before);
});

/* ------------------------- regression fixes ------------------------------ */

test('explicit archive of the primary promotes another active session', () => {
  const world = buildWorld();
  const res = adminCall(world, 'adminArchiveSession_', { sessionId: 'sesi-1' });
  assert.equal(res.ok, true);
  assert.equal(res.archived.id, 'sesi-1');
  assert.equal(res.questionCount, 3, 'archived primary snapshot has the old questions');
  assert.equal(res.activeSessionId, 'sesi-2');
  assert.equal(settingValue(world, 'active_session_id'), 'sesi-2');
  assert.equal(sesiCell(world, 'sesi-1', 3), 'arkib');

  const boot = adminCall(world, 'adminBootstrap_', {});
  assert.equal(boot.session.id, 'sesi-2');
  assert.equal(boot.primarySession.id, 'sesi-2');
  assert.equal(boot.primarySession.name, 'Kelas B');

  // Legacy global code now resolves to the new primary (sesi-2) and its paper.
  const start = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  assert.equal(start.ok, true);
  assert.equal(start.sessionId, 'sesi-2');
  assert.equal(start.questions.length, 2);
  // Archived primary's own code no longer resolves.
  const old = call(world, 'startAttempt_', { matric: '654321', code: 'AAAA11' });
  assert.equal(old.ok, false);
  // Archived primary's snapshot is preserved.
  const snap = JSON.parse(sesiCell(world, 'sesi-1', 13));
  assert.equal(snap.length, 3);
});

test('explicit archive of the last active primary creates a replacement', () => {
  const world = buildWorld({ sesiRows: [sesiRow({ id: 'sesi-1', name: 'Sesi Utama', accessCode: 'AAAA11' })] });
  const res = adminCall(world, 'adminArchiveSession_', { sessionId: 'sesi-1' });
  assert.equal(res.ok, true);
  assert.equal(res.archived.id, 'sesi-1');
  assert.equal(res.activeSessionId, 'sesi-2');
  assert.ok(res.replacementSession);
  assert.equal(res.replacementSession.id, 'sesi-2');
  assert.equal(res.replacementSession.status, 'aktif');
  assert.equal(res.replacementSession.name, 'Sesi 2');
  assert.equal(res.replacementSession.questionCount, 0);
  assert.match(res.replacementSession.accessCode, CODE_RE);
  assert.equal(settingValue(world, 'active_session_id'), 'sesi-2');
  assert.equal(sesiCell(world, 'sesi-1', 3), 'arkib');
  assert.equal(sesiCell(world, 'sesi-2', 13), '[]');

  const boot = adminCall(world, 'adminBootstrap_', {});
  assert.equal(boot.session.id, 'sesi-2');
  assert.equal(boot.primarySession.id, 'sesi-2');
  const oldStart = call(world, 'startAttempt_', { matric: '123456', code: 'AAAA11' });
  assert.equal(oldStart.ok, false);
});

test('explicit archive of a non-primary session leaves primary rows and blanks alone', () => {
  const world = buildWorld();
  world.ss.getSheetByName('Attempts').appendRow([
    'tok-blank', '654321', new Date(NOW - MIN).toISOString(),
    new Date(NOW + MIN).toISOString(), '', false, '', ''
  ]);
  world.ss.getSheetByName('Submissions').appendRow([
    '2026-06-01T01:00:00.000Z', 'tok-old', '654321', 'Balqis Binti', 'Kelas A',
    'KBT3013', 'Sistem Pengesahan', 'Sem 1', 15, 75, 2, 1, '5m 0s', '[]', '', 'practice'
  ]);

  const before = adminCall(world, 'adminBootstrap_', {});
  const s1 = before.sessions.filter(function (s) { return s.id === 'sesi-1'; })[0];
  const s2 = before.sessions.filter(function (s) { return s.id === 'sesi-2'; })[0];
  assert.equal(s1.attemptCount, 1);
  assert.equal(s1.activeAttempts, 1);
  assert.equal(s1.submissionCount, 1);
  assert.equal(s2.attemptCount, 0);
  assert.equal(s2.activeAttempts, 0);
  assert.equal(s2.submissionCount, 0);

  const res = adminCall(world, 'adminArchiveSession_', { sessionId: 'sesi-2' });
  assert.equal(res.ok, true, 'blank primary attempt must not block archiving sesi-2');
  assert.equal(res.questionCount, 2);
  assert.equal(attemptRows(world)[0][7], '', 'blank attempt row stays untagged');
  assert.equal(submissionRows(world)[0][14], '', 'blank submission row stays untagged');

  const bySession = adminCall(world, 'adminResults_', { sessionId: 'sesi-2' });
  assert.equal(bySession.submissions.length, 0);
  const primaryResults = adminCall(world, 'adminResults_', { sessionId: 'sesi-1' });
  assert.equal(primaryResults.submissions.length, 1, 'legacy blank submission belongs to primary');
});

test('blank attempt rows belong only to the primary session', () => {
  const world = buildWorld();
  world.ss.getSheetByName('Attempts').appendRow([
    'tok-blank', '123456', new Date(NOW - MIN).toISOString(),
    new Date(NOW + MIN).toISOString(), '', false, '', ''
  ]);
  assert.equal(JSON.parse(JSON.stringify(world.ctx.countOpenAttemptsForSession_('sesi-1'))), 1);
  assert.equal(JSON.parse(JSON.stringify(world.ctx.countOpenAttemptsForSession_('sesi-2'))), 0);
  const foundOther = world.ctx.findAttemptByMatric_('123456', 'sesi-2');
  assert.equal(foundOther, null);
  const foundPrimary = JSON.parse(JSON.stringify(world.ctx.findAttemptByMatric_('123456', 'sesi-1')));
  assert.equal(foundPrimary.token, 'tok-blank');

  const fresh = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(fresh.ok, true, 'blank primary attempt must not block a sesi-2 attempt');
  assert.equal(fresh.resumed, false);
  assert.equal(fresh.sessionId, 'sesi-2');
  const legacy = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.resumed, true);
  assert.equal(legacy.token, 'tok-blank');
  assert.equal(legacy.sessionId, 'sesi-1');
});

test('ensureActiveSessionSetup_ seeds an empty snapshot once and never clobbers edits', () => {
  const world = buildWorld();
  assert.equal(sesiCell(world, 'sesi-1', 13), '', 'starts without a snapshot');
  world.ctx.setupTestData();
  assert.equal(JSON.parse(sesiCell(world, 'sesi-1', 13)).length, 3, 'legacy Soalan seeded');
  const saved = adminCall(world, 'adminSaveQuestions_', {
    sessionId: 'sesi-1',
    questions: [{ q: 'Kekal?', options: ['a', 'b', 'c', 'd'], correct: 1, explanation: '' }]
  });
  assert.equal(saved.ok, true);
  world.ctx.setupTestData();
  const after = adminCall(world, 'adminGetQuestions_', { sessionId: 'sesi-1' });
  assert.equal(after.questionCount, 1);
  assert.equal(after.questions[0].q, 'Kekal?');
  const start = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  assert.equal(start.ok, true);
  assert.equal(start.questions.length, 1);
  assert.equal(start.questions[0].q, 'Kekal?');
});

test('adminSaveQuestions_ response reflects the post-write question count', () => {
  const world = buildWorld();
  const one = adminCall(world, 'adminSaveQuestions_', {
    sessionId: 'sesi-2',
    questions: [{ q: 'Satu?', options: ['a', 'b', 'c', 'd'], correct: 0, explanation: '' }]
  });
  assert.equal(one.ok, true);
  assert.equal(one.questionCount, 1);
  assert.equal(one.session.questionCount, 1);
  const zero = adminCall(world, 'adminSaveQuestions_', { sessionId: 'sesi-2', questions: [] });
  assert.equal(zero.ok, true);
  assert.equal(zero.questionCount, 0);
  assert.equal(zero.session.questionCount, 0);
});

test('session list reports live attempt and submission counts', () => {
  const world = buildWorld();
  const start = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(start.ok, true);
  const mid = adminCall(world, 'adminBootstrap_', {});
  const mid2 = mid.sessions.filter(function (s) { return s.id === 'sesi-2'; })[0];
  assert.equal(mid2.attemptCount, 1);
  assert.equal(mid2.activeAttempts, 1);
  assert.equal(mid2.submissionCount, 0);
  assert.equal(sesiCell(world, 'sesi-2', 14), 0, 'stored counter column is not used for live stats');
  assert.equal(sesiCell(world, 'sesi-2', 15), 0);

  const sub = call(world, 'submitAttempt_', {
    token: start.token, matric: '123456', answers: [{ q: 0, selected: 1 }, { q: 1, selected: 0 }]
  });
  assert.equal(sub.ok, true);
  const after = adminCall(world, 'adminBootstrap_', {});
  const after2 = after.sessions.filter(function (s) { return s.id === 'sesi-2'; })[0];
  assert.equal(after2.attemptCount, 1);
  assert.equal(after2.submissionCount, 1);
  assert.equal(after2.activeAttempts, 0);
});

test('primary session name follows rename and legacy archive newName', () => {
  const world = buildWorld();
  const renamed = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-1', name: 'Utama Baharu' });
  assert.equal(renamed.ok, true);
  let list = JSON.parse(JSON.stringify(world.ctx.sessionListForUi_()));
  assert.equal(list.primary.name, 'Utama Baharu');
  let boot = adminCall(world, 'adminBootstrap_', {});
  assert.equal(boot.primarySession.name, 'Utama Baharu');

  const arch = adminCall(world, 'adminArchiveSession_', { newName: 'Sesi Oktober' });
  assert.equal(arch.ok, true);
  assert.equal(arch.archived.id, 'sesi-1');
  assert.equal(arch.session.id, 'sesi-3');
  assert.equal(arch.session.name, 'Sesi Oktober');
  assert.equal(settingValue(world, 'active_session_id'), 'sesi-3');
  boot = adminCall(world, 'adminBootstrap_', {});
  assert.equal(boot.session.id, 'sesi-3');
  assert.equal(boot.session.name, 'Sesi Oktober');
  assert.equal(boot.primarySession.id, 'sesi-3');
  assert.equal(boot.primarySession.name, 'Sesi Oktober');
});

test('session codes cannot collide with global or roster codes', () => {
  const world = buildWorld();
  const globalClash = adminCall(world, 'adminCreateSession_', { name: 'X', accessCode: 'GLOBAL1' });
  assert.equal(globalClash.ok, false);
  assert.equal(globalClash.code, 'CODE_TAKEN');
  const rosterClash = adminCall(world, 'adminCreateSession_', { name: 'X', accessCode: 'AB123' });
  assert.equal(rosterClash.ok, false);
  assert.equal(rosterClash.code, 'CODE_TAKEN');
  const saveClash = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', accessCode: 'GLOBAL1' });
  assert.equal(saveClash.ok, false);
  assert.equal(saveClash.code, 'CODE_TAKEN');

  const settingsClash = adminCall(world, 'adminSaveSettings_', {
    settings: { access_code: 'CLASSB', code_mode: 'shared', require_roster: true }
  });
  assert.equal(settingsClash.ok, false);
  assert.equal(settingsClash.code, 'CODE_TAKEN');
  assert.equal(settingValue(world, 'access_code'), 'GLOBAL1', 'global code unchanged');

  const rosterSessionClash = adminCall(world, 'adminSaveRoster_', {
    roster: [{ matric: '123456', name: 'Ali', className: 'Kelas A', code: 'CLASSB', active: true }]
  });
  assert.equal(rosterSessionClash.ok, false);
  assert.equal(rosterSessionClash.code, 'CODE_TAKEN');
});

test('archived sessions reject config, question and session edits', () => {
  const world = buildWorld();
  const arch = adminCall(world, 'adminArchiveSession_', { sessionId: 'sesi-2' });
  assert.equal(arch.ok, true);
  const cfg = adminCall(world, 'adminSaveConfig_', {
    sessionId: 'sesi-2',
    config: { kod: 'X', subjek: 'Y', semester: 'Z', mode: 'exam', max_time: 30, total_min: 10, arahan: '' }
  });
  assert.equal(cfg.ok, false);
  assert.match(cfg.error, /arkib/i);
  const q = adminCall(world, 'adminSaveQuestions_', {
    sessionId: 'sesi-2',
    questions: [{ q: 'Baru?', options: ['a', 'b', 'c', 'd'], correct: 0, explanation: '' }]
  });
  assert.equal(q.ok, false);
  assert.match(q.error, /arkib/i);
  const s = adminCall(world, 'adminSaveSession_', { sessionId: 'sesi-2', name: 'Tukar' });
  assert.equal(s.ok, false);
  assert.match(s.error, /arkib/i);
  assert.equal(sesiCell(world, 'sesi-2', 2), 'Kelas B');
  assert.equal(sesiCell(world, 'sesi-2', 6), 'KBT9999');
  assert.equal(sesiCell(world, 'sesi-2', 3), 'arkib');
});

test('public login config previews another active session when primary paper is empty', () => {
  const rows = [
    sesiRow({ id: 'sesi-1', name: 'Sesi Utama', questionsJson: '[]', accessCode: 'AAAA11' }),
    sesiRow({
      id: 'sesi-2', name: 'Kelas B', questionsJson: JSON.stringify(SESI2_QUESTIONS),
      accessCode: 'CLASSB', mode: 'exam', maxTime: 90, totalMin: 20, kod: 'KBT9999', subjek: 'Ujian Kelas B'
    })
  ];
  const world = buildWorld({ sesiRows: rows });
  const pub = call(world, 'publicConfigAction_', {});
  assert.equal(pub.ok, true);
  assert.equal(pub.questionCount, 2);
  assert.equal(pub.config.kod, 'KBT9999');
  assert.equal(pub.activeSessions, 2);
  const blocked = call(world, 'startAttempt_', { matric: '123456', code: 'GLOBAL1' });
  assert.equal(blocked.ok, false);
  const okStart = call(world, 'startAttempt_', { matric: '123456', code: 'CLASSB' });
  assert.equal(okStart.ok, true);
  assert.equal(okStart.questions.length, 2);
});
