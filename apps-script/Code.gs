/**
 * UJIAN DQ — Apps Script backend (v2.0.0)
 *
 * Bound to the exam spreadsheet. Reads private tabs and acts as the
 * authoritative grader. The browser never needs the answer key.
 *
 * Tabs required (names are configurable in SHEETS below):
 *   Config      — display values (kod, subjek, semester, max_time, mode, total_min, arahan)
 *   Settings    — PRIVATE, key | value (access_code, code_mode, require_roster, active_session_id)
 *   Soalan      — PRIVATE, questions INCLUDING jawapan/keterangan
 *   Roster      — PRIVATE, matric | name | className | code | active
 *   Sesi        — PRIVATE, session metadata + archived snapshots
 *   Attempts    — PRIVATE, one row per started attempt (with session_id)
 *   Submissions — PRIVATE, one row per submitted attempt (with session_id, mode)
 *
 * Deploy: Deploy > New deployment > Web app
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * Panel admin (/#/admin) menggunakan Script Properties:
 *   ADMIN_PASSWORD — kata laluan admin/lecturer (tetapkan di Project Settings > Script Properties)
 *   ADMIN_SESSIONS — dikendalikan automatik oleh backend (token sesi 4 jam, maks 20 sesi)
 *
 * Selepas kemas kini kod: jalankan setupTestData() sekali untuk migrasi
 * (tambah tab Sesi, lajur session_id/mode/arahan dan sesi aktif pertama).
 *
 * Lihat README.md untuk langkah pemasangan, migrasi dan penggunaan.
 */

const SHEETS = {
  CONFIG: 'Config',
  SETTINGS: 'Settings',
  QUESTIONS: 'Soalan',
  ROSTER: 'Roster',
  SESSIONS: 'Sesi',
  ATTEMPTS: 'Attempts',
  SUBMISSIONS: 'Submissions'
};

const SESSION_HEADERS = [
  'id', 'nama', 'status', 'created_at', 'archived_at',
  'kod', 'subjek', 'semester', 'mode', 'max_time', 'total_min', 'arahan',
  'questions_json', 'attempt_count', 'submission_count'
];
const QUESTION_HEADERS = ['soalan', 'pilihan_1', 'pilihan_2', 'pilihan_3', 'pilihan_4', 'jawapan', 'keterangan'];
const ATTEMPT_HEADERS = ['token', 'matric', 'start', 'expires', 'orderJson', 'used', 'score', 'session_id'];
const SUBMISSION_HEADERS = [
  'submittedAt', 'token', 'matric', 'name', 'className', 'kod', 'subject', 'semester',
  'score', 'percentage', 'correct', 'incorrect', 'time', 'detailsJson', 'session_id', 'mode'
];

const DEFAULT_ARAHAN = [
  'Log masuk menggunakan nombor matrik dan kod akses kelas anda.',
  'Setiap soalan mempunyai had masa {maxTime} saat. Jika masa tamat, soalan itu dikira salah dan ujian bergerak ke soalan seterusnya.',
  'Jumlah masa keseluruhan ialah {totalMin} minit. Jawapan dihantar secara automatik apabila masa tamat.',
  'Markah dikira dan disahkan oleh pelayan. Dalam mod peperiksaan, jawapan dikunci apabila anda meneruskan ke soalan seterusnya. Dalam mod latihan, maklum balas dan penerangan dipaparkan serta-merta.'
].join('\n');

const MAX_TOTAL_MARKS = 20;
const MAX_QUESTIONS = 500;
const SUBMIT_GRACE_MS = 2 * 60 * 1000; // 2 min grace for the submit request itself
const DEFAULT_TOTAL_MIN = 120;
const VERSION = '2.0.0';
const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000;
const ADMIN_MAX_SESSIONS = 20;
const ADMIN_LOGIN_DELAY_MS = 800;

/* ============================ HTTP entry points ============================ */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = String(p.action || 'ping').trim().toLowerCase();
  var cb = p.callback || '';
  try {
    if (action === 'ping') return jsonp_(ok_({ version: VERSION, time: new Date().toISOString() }), cb);
    if (action === 'public_config') return jsonp_(publicConfigAction_(), cb);
    if (action === 'start') return jsonp_(startAttempt_(p), cb);
    if (action === 'submit') return jsonp_(submitAttempt_(p), cb);
    return jsonp_(err_('Aksi tidak dikenali.'), cb);
  } catch (err) {
    return jsonp_(err_('Ralat pelayan: ' + msg_(err)), cb);
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) || '';
    var data = raw ? JSON.parse(raw) : {};
    var action = String(data.action || '').trim().toLowerCase();
    if (action === 'ping') return jsonp_(ok_({ version: VERSION, time: new Date().toISOString() }), '');
    if (action === 'public_config') return jsonp_(publicConfigAction_(), '');
    if (action === 'start') return jsonp_(startAttempt_(data), '');
    if (action === 'submit') return jsonp_(submitAttempt_(data), '');
    if (action === 'admin_login') return jsonp_(adminLogin_(data), '');
    if (action === 'admin_logout') return jsonp_(adminLogout_(data), '');
    if (action === 'admin_bootstrap') return jsonp_(adminBootstrap_(data), '');
    if (action === 'admin_save_config') return jsonp_(adminSaveConfig_(data), '');
    if (action === 'admin_save_settings') return jsonp_(adminSaveSettings_(data), '');
    if (action === 'admin_save_roster') return jsonp_(adminSaveRoster_(data), '');
    if (action === 'admin_change_password') return jsonp_(adminChangePassword_(data), '');
    if (action === 'admin_get_questions') return jsonp_(adminGetQuestions_(data), '');
    if (action === 'admin_save_questions') return jsonp_(adminSaveQuestions_(data), '');
    if (action === 'admin_results') return jsonp_(adminResults_(data), '');
    if (action === 'admin_result_detail') return jsonp_(adminResultDetail_(data), '');
    if (action === 'admin_archive_session') return jsonp_(adminArchiveSession_(data), '');
    // Backward compatibility with the old webhook payload (no action field).
    if (!action && data.matric) return jsonp_(legacySubmit_(data), '');
    return jsonp_(err_('Aksi tidak dikenali.'), '');
  } catch (err) {
    return jsonp_(err_('Ralat pelayan: ' + msg_(err)), '');
  }
}

/* ================================ Actions ================================= */

// Public, read-only configuration for the login screen. Never includes secrets.
function publicConfigAction_() {
  var cfg = getConfig_();
  var questions = loadQuestions_();
  return ok_({
    config: publicConfig_(cfg),
    questionCount: questions.length,
    totalMarks: MAX_TOTAL_MARKS,
    serverTime: new Date().toISOString()
  });
}

function startAttempt_(data) {
  var access = requireAccess_(data);
  if (!access.ok) return access;

  var cfg = getConfig_();
  var mode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
  var questions = loadQuestions_();
  if (!questions.length) return err_('Tiada soalan sah ditemui dalam tab Soalan.');
  var activeSession = getActiveSession_();
  var sessionId = activeSession.id;

  var student = access.student;
  var matric = student.matric;
  var now = Date.now();
  var totalMin = parseInt(cfg.total_min, 10);
  if (isNaN(totalMin) || totalMin <= 0) totalMin = DEFAULT_TOTAL_MIN;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var existing = findAttemptByMatric_(matric, sessionId);
    if (existing) {
      var exp = Date.parse(existing.expires);
      if (!attemptIsUsed_(existing.used) && !isNaN(exp) && exp > now) {
        // Resume an attempt that was started but not submitted (same session only).
        var order = safeParse_(existing.order);
        if (!order.length) order = shuffle_(questions.length);
        return ok_({
          resumed: true,
          token: existing.token,
          mode: mode,
          expires: existing.expires,
          serverTime: new Date(now).toISOString(),
          order: order,
          questions: sanitizeQuestions_(questions, mode),
          config: publicConfig_(cfg),
          student: { matric: matric, name: student.name, className: student.className }
        });
      }
      return err_('Percubaan untuk matrik ini telah digunakan atau telah tamat.');
    }

    var token = Utilities.getUuid();
    var newOrder = shuffle_(questions.length);
    var expires = new Date(now + totalMin * 60000).toISOString();
    getSheet_(SHEETS.ATTEMPTS).appendRow([
      token, matric, new Date(now).toISOString(), expires, JSON.stringify(newOrder), false, '', sessionId
    ]);

    return ok_({
      resumed: false,
      token: token,
      mode: mode,
      expires: expires,
      serverTime: new Date(now).toISOString(),
      order: newOrder,
      questions: sanitizeQuestions_(questions, mode),
      config: publicConfig_(cfg),
      student: { matric: matric, name: student.name, className: student.className }
    });
  } finally {
    lock.releaseLock();
  }
}

function submitAttempt_(data) {
  var token = String(data.token || '').trim();
  var matric = String(data.matric || '').trim().toUpperCase();
  if (!token) return err_('Token percubaan diperlukan.');
  if (!matric) return err_('Nombor matrik diperlukan.');

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var activeSession = getActiveSession_();
    var sessionId = activeSession.id;
    var attempt = findAttemptByToken_(token);
    if (!attempt) return err_('Token percubaan tidak sah.');
    if (String(attempt.matric || '').trim().toUpperCase() !== matric) return err_('Token bukan milik matrik ini.');
    if (attempt.sessionId && attempt.sessionId !== sessionId) return err_('Sesi percubaan ini telah diarkibkan.');
    if (attemptIsUsed_(attempt.used)) return err_('Percubaan ini telah dihantar.');

    var now = Date.now();
    var exp = Date.parse(attempt.expires);
    if (!isNaN(exp) && now > exp + SUBMIT_GRACE_MS) return err_('Masa percubaan telah tamat.');

    var cfg = getConfig_();
    var mode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
    var questions = loadQuestions_();
    if (!questions.length) return err_('Tiada soalan sah ditemui dalam tab Soalan.');

    var byQ = parseAnswers_(data.answers);
    var correctCount = 0;
    var details = [];

    for (var i = 0; i < questions.length; i++) {
      var selected = Object.prototype.hasOwnProperty.call(byQ, i) ? byQ[i] : null;
      var isCorrect = selected === questions[i].correct;
      if (isCorrect) correctCount++;
      details.push({
        q: i,
        question: questions[i].q,
        options: questions[i].options.slice(),
        selected: selected,
        correct: questions[i].correct,
        isCorrect: isCorrect,
        explanation: questions[i].explanation
      });
    }

    var total = questions.length;
    var score = Math.round((correctCount * MAX_TOTAL_MARKS / total) * 10) / 10;
    var percentage = Math.round(correctCount * 100 / total);
    var startMs = Date.parse(attempt.start);
    var timeSec = isNaN(startMs) ? 0 : Math.max(0, Math.round((now - startMs) / 1000));
    var timeText = Math.floor(timeSec / 60) + 'm ' + (timeSec % 60) + 's';

    // Identity comes from the roster, not from the client payload.
    var student = loadRoster_()[matric] || {};
    var name = student.name || String(data.name || '').trim();
    var className = student.className || String(data.className || '').trim();

    getSheet_(SHEETS.ATTEMPTS).getRange(attempt.row, 6, 1, 2).setValues([[true, score]]);
    getSheet_(SHEETS.SUBMISSIONS).appendRow([
      new Date(now).toISOString(),
      token,
      safeCell_(matric),
      safeCell_(name),
      safeCell_(className),
      safeCell_(str_(cfg.kod)),
      safeCell_(str_(cfg.subjek)),
      safeCell_(str_(cfg.semester)),
      score,
      percentage,
      correctCount,
      total - correctCount,
      safeCell_(timeText),
      safeCell_(JSON.stringify(details)),
      safeCell_(sessionId),
      mode
    ]);

    var response = {
      score: score,
      percentage: percentage,
      correct: correctCount,
      incorrect: total - correctCount,
      total: total,
      time: timeText,
      mode: mode
    };
    // In exam mode, do not reveal the answer key in the submission response.
    if (mode !== 'exam') response.details = details;
    return ok_(response);
  } finally {
    lock.releaseLock();
  }
}

// Accepts the old front-end payload so switching link_sheets does not drop marks.
// These rows are explicitly marked unverified.
function legacySubmit_(data) {
  var matric = String(data.matric || '').trim().toUpperCase();
  if (!matric) return err_('Nombor matrik diperlukan.');
  var score = parseFloat(data.score);
  var pct = parseFloat(data.percentage);
  var activeSession = getActiveSession_();
  var cfg = getConfig_();
  var mode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
  getSheet_(SHEETS.SUBMISSIONS).appendRow([
    new Date().toISOString(),
    'legacy',
    safeCell_(matric),
    safeCell_(data.name || ''),
    safeCell_(data.className || ''),
    safeCell_(data.kod || cfg.kod || ''),
    safeCell_(data.subject || cfg.subjek || ''),
    safeCell_(data.semester || cfg.semester || ''),
    isNaN(score) ? '' : score,
    isNaN(pct) ? '' : pct,
    safeCell_(data.correct == null ? '' : data.correct),
    safeCell_(data.incorrect == null ? '' : data.incorrect),
    safeCell_(data.time || ''),
    safeCell_('LEGACY_UNVERIFIED'),
    safeCell_(activeSession.id),
    mode
  ]);
  return ok_({ legacy: true });
}

/* ============================== Admin actions ============================= */
// The admin password lives in Script Properties (ADMIN_PASSWORD), never in the
// spreadsheet or front-end. Login returns a random session token (4h TTL) that
// the admin UI sends in the POST body for every admin action.

function getAdminPassword_() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '');
}

function timingSafeEqual_(a, b) {
  a = String(a == null ? '' : a);
  b = String(b == null ? '' : b);
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
  return diff === 0;
}

function authErr_(message) {
  return err_(message, 'ADMIN_AUTH');
}

function getSessions_() {
  var raw = PropertiesService.getScriptProperties().getProperty('ADMIN_SESSIONS') || '';
  if (!raw) return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveSessions_(sessions) {
  PropertiesService.getScriptProperties().setProperty('ADMIN_SESSIONS', JSON.stringify(sessions));
}

function pruneSessions_(sessions, now) {
  var out = {};
  var tokens = [];
  Object.keys(sessions || {}).forEach(function (token) {
    var s = sessions[token];
    if (s && Number(s.exp) > now) {
      out[token] = { exp: Number(s.exp), created: Number(s.created) || 0 };
      tokens.push(token);
    }
  });
  if (tokens.length > ADMIN_MAX_SESSIONS) {
    tokens.sort(function (a, b) { return out[a].exp - out[b].exp; });
    while (tokens.length > ADMIN_MAX_SESSIONS) delete out[tokens.shift()];
  }
  return out;
}

function createSession_(sessions, now) {
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  var exp = now + ADMIN_SESSION_TTL_MS;
  sessions[token] = { exp: exp, created: now };
  saveSessions_(sessions);
  return { token: token, expiresAt: new Date(exp).toISOString() };
}

function requireAdmin_(data) {
  var token = String(data && data.token || '');
  if (!token) return authErr_('Sesi admin diperlukan. Sila log masuk.');
  var now = Date.now();
  var sessions = pruneSessions_(getSessions_(), now);
  if (!sessions[token]) return authErr_('Sesi admin telah tamat atau tidak sah. Sila log masuk semula.');
  return ok_({ token: token });
}

function adminLogin_(data) {
  var expected = getAdminPassword_();
  if (!expected) {
    return err_('Kata laluan admin belum ditetapkan. Tetapkan ADMIN_PASSWORD dalam Script Properties.', 'ADMIN_NOT_SET');
  }
  var password = String(data && data.password != null ? data.password : '');
  if (!password || !timingSafeEqual_(password, expected)) {
    Utilities.sleep(ADMIN_LOGIN_DELAY_MS);
    return err_('Kata laluan admin tidak sah.', 'ADMIN_LOGIN');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var now = Date.now();
    var sessions = pruneSessions_(getSessions_(), now);
    return ok_(createSession_(sessions, now));
  } finally {
    lock.releaseLock();
  }
}

function adminLogout_(data) {
  var token = String(data && data.token || '');
  if (!token) return ok_({ loggedOut: true });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sessions = pruneSessions_(getSessions_(), Date.now());
    delete sessions[token];
    saveSessions_(sessions);
    return ok_({ loggedOut: true });
  } finally {
    lock.releaseLock();
  }
}

function adminConfigFrom_(cfg) {
  var hasArahan = Object.prototype.hasOwnProperty.call(cfg, 'arahan');
  return {
    kod: str_(cfg.kod),
    subjek: str_(cfg.subjek),
    semester: str_(cfg.semester),
    max_time: parseInt(cfg.max_time, 10) > 0 ? parseInt(cfg.max_time, 10) : 180,
    total_min: parseInt(cfg.total_min, 10) > 0 ? parseInt(cfg.total_min, 10) : DEFAULT_TOTAL_MIN,
    mode: String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice',
    arahan: hasArahan ? String(cfg.arahan == null ? '' : cfg.arahan).trim() : DEFAULT_ARAHAN
  };
}

function adminSettingsFrom_(settings) {
  var mode = String(settings.code_mode || 'shared').trim().toLowerCase() === 'per_student' ? 'per_student' : 'shared';
  return {
    access_code: String(settings.access_code == null ? '' : settings.access_code).trim(),
    code_mode: mode,
    require_roster: isTrue_(settings.require_roster, true)
  };
}

function rosterList_() {
  var sh = getSpreadsheet_().getSheetByName(SHEETS.ROSTER);
  if (!sh) return [];
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  var cols = Math.min(Math.max(sh.getLastColumn(), 5), 5);
  var values = sh.getRange(2, 1, lastRow - 1, cols).getValues();
  var out = [];
  values.forEach(function (r) {
    var matric = String(r[0] == null ? '' : r[0]).trim().toUpperCase();
    if (!matric) return;
    out.push({
      matric: matric,
      name: String(r[1] == null ? '' : r[1]).trim(),
      className: String(r[2] == null ? '' : r[2]).trim(),
      code: String(r[3] == null ? '' : r[3]).trim(),
      active: isActive_(r[4]) ? 'ya' : 'tidak'
    });
  });
  return out;
}

function adminBootstrap_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var activeSession = getActiveSession_();
  var sessionInfo = sessionInfo_(activeSession);
  return ok_({
    config: adminConfigFrom_(getConfig_()),
    settings: adminSettingsFrom_(getSettings_()),
    roster: rosterList_(),
    session: sessionInfo,
    sessions: sessionListForUi_(),
    passwordSet: getAdminPassword_().length > 0,
    serverTime: new Date().toISOString()
  });
}

function adminSaveConfig_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var input = (data && data.config) || {};
  var normalized = normalizeAdminConfig_(input);
  if (!normalized.ok) return normalized;
  var clean = normalized.config;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = getSheet_(SHEETS.CONFIG);
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, '_');
    });
    var fields = ['kod', 'subjek', 'semester', 'max_time', 'total_min', 'mode', 'arahan'];
    fields.forEach(function (field) {
      var col = headers.indexOf(field);
      if (col === -1) {
        col = headers.length;
        headers.push(field);
        sh.getRange(1, col + 1).setValue(field).setFontWeight('bold');
      }
      sh.getRange(2, col + 1).setValue(clean[field]);
    });
    return ok_({ config: adminConfigFrom_(getConfig_()) });
  } finally {
    lock.releaseLock();
  }
}

function normalizeAdminConfig_(input) {
  var kod = str_(input.kod);
  var subjek = str_(input.subjek);
  var semester = str_(input.semester);
  var maxTime = parseInt(input.max_time, 10);
  var totalMin = parseInt(input.total_min, 10);
  var mode = str_(input.mode || 'practice').toLowerCase();
  var arahan = String(input.arahan == null ? '' : input.arahan).replace(/\r\n?/g, '\n').trim();

  if (!kod) return err_('Kod subjek diperlukan.');
  if (kod.length > 30) return err_('Kod subjek terlalu panjang.');
  if (!subjek) return err_('Nama subjek diperlukan.');
  if (subjek.length > 120) return err_('Nama subjek terlalu panjang.');
  if (!semester) return err_('Semester diperlukan.');
  if (semester.length > 120) return err_('Semester terlalu panjang.');
  if (isNaN(maxTime) || maxTime < 10 || maxTime > 3600) return err_('Had masa soalan mesti antara 10 hingga 3600 saat.');
  if (isNaN(totalMin) || totalMin < 1 || totalMin > 600) return err_('Had masa keseluruhan mesti antara 1 hingga 600 minit.');
  if (mode !== 'practice' && mode !== 'exam') return err_('Mod mesti practice atau exam.');
  if (arahan.length > 4000) return err_('Arahan ujian terlalu panjang (maksimum 4000 aksara).');

  return ok_({
    config: {
      kod: kod,
      subjek: subjek,
      semester: semester,
      max_time: maxTime,
      total_min: totalMin,
      mode: mode,
      arahan: arahan
    }
  });
}

function adminSaveSettings_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var input = (data && data.settings) || {};
  var normalized = normalizeAdminSettings_(input);
  if (!normalized.ok) return normalized;
  var clean = normalized.settings;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = ensureSheet_(getSpreadsheet_(), SHEETS.SETTINGS, ['key', 'value']);
    writeSetting_(sh, 'access_code', clean.access_code);
    writeSetting_(sh, 'code_mode', clean.code_mode);
    writeSetting_(sh, 'require_roster', clean.require_roster ? 'ya' : 'tidak');
    return ok_({ settings: clean });
  } finally {
    lock.releaseLock();
  }
}

function normalizeAdminSettings_(input) {
  var accessCode = String(input.access_code == null ? '' : input.access_code).trim();
  var codeMode = String(input.code_mode || 'shared').trim().toLowerCase();
  var requireRoster = isTrue_(input.require_roster, true);

  if (codeMode !== 'shared' && codeMode !== 'per_student') return err_('Mod kod mesti shared atau per_student.');
  if (accessCode.length > 100) return err_('Kod akses terlalu panjang.');
  if (codeMode === 'shared' && accessCode.length < 4) return err_('Kod akses bersama mesti sekurang-kurangnya 4 aksara.');

  return ok_({
    settings: {
      access_code: accessCode,
      code_mode: codeMode,
      require_roster: requireRoster
    }
  });
}

function writeSetting_(sh, key, value) {
  var lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    var values = sh.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var i = 0; i < values.length; i++) {
      var k = String(values[i][0] == null ? '' : values[i][0]).trim().toLowerCase().replace(/\s+/g, '_');
      if (k === key) {
        sh.getRange(i + 2, 2).setValue(value);
        return;
      }
    }
  }
  sh.appendRow([key, value]);
}

function adminSaveRoster_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var rows = data && data.roster;
  if (!Array.isArray(rows)) return err_('Senarai roster tidak sah.');
  if (rows.length > 1000) return err_('Roster melebihi had 1000 pelajar.');

  var clean = [];
  var seen = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i] || {};
    var matric = String(r.matric == null ? '' : r.matric).trim().toUpperCase();
    var name = String(r.name == null ? '' : r.name).trim();
    var className = String(r.className == null ? '' : r.className).trim();
    var code = String(r.code == null ? '' : r.code).trim();
    var active = isTrue_(r.active, true) ? 'ya' : 'tidak';
    if (!matric) return err_('Baris ' + (i + 1) + ': nombor matrik diperlukan.');
    if (matric.length > 60) return err_('Baris ' + (i + 1) + ': nombor matrik terlalu panjang.');
    if (!name) return err_('Baris ' + (i + 1) + ': nama pelajar diperlukan.');
    if (name.length > 150) return err_('Baris ' + (i + 1) + ': nama pelajar terlalu panjang.');
    if (className.length > 80) return err_('Baris ' + (i + 1) + ': nama kelas terlalu panjang.');
    if (code.length > 80) return err_('Baris ' + (i + 1) + ': kod akses terlalu panjang.');
    if (seen[matric]) return err_('Matrik berganda: ' + matric + '.');
    seen[matric] = true;
    clean.push([matric, name, className, code, active]);
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getSpreadsheet_();
    var sh = ensureSheet_(ss, SHEETS.ROSTER, ['matric', 'name', 'className', 'code', 'active']);
    var lastRow = Math.max(sh.getLastRow(), 1);
    if (lastRow >= 2) sh.getRange(2, 1, lastRow - 1, 5).clearContent();
    if (clean.length) sh.getRange(2, 1, clean.length, 5).setValues(clean);
    return ok_({ roster: rosterList_() });
  } finally {
    lock.releaseLock();
  }
}

function adminChangePassword_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var expected = getAdminPassword_();
  if (!expected) return err_('Kata laluan admin belum ditetapkan.', 'ADMIN_NOT_SET');
  var current = String(data && data.currentPassword != null ? data.currentPassword : '');
  var next = String(data && data.newPassword != null ? data.newPassword : '');
  if (!current || !timingSafeEqual_(current, expected)) {
    Utilities.sleep(ADMIN_LOGIN_DELAY_MS);
    return err_('Kata laluan semasa tidak sah.', 'ADMIN_LOGIN');
  }
  if (next.length < 8) return err_('Kata laluan baru mesti sekurang-kurangnya 8 aksara.');
  if (next.length > 200) return err_('Kata laluan baru terlalu panjang.');

  PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD', next);
  // Invalidate every existing session and issue a fresh token for this device.
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sessions = {};
    return ok_(createSession_(sessions, Date.now()));
  } finally {
    lock.releaseLock();
  }
}

/* ============================ Sesi & keputusan ============================ */

function str_(value) {
  return String(value == null ? '' : value).trim();
}

function resolveArahan_(cfg) {
  if (Object.prototype.hasOwnProperty.call(cfg || {}, 'arahan')) {
    return String(cfg.arahan == null ? '' : cfg.arahan).trim();
  }
  return DEFAULT_ARAHAN;
}

function sessionsSheet_() {
  return ensureSheet_(getSpreadsheet_(), SHEETS.SESSIONS, SESSION_HEADERS);
}

function readSessions_() {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.SESSIONS);
  if (!sh || sh.getLastRow() < 2) return [];
  var lastRow = sh.getLastRow();
  var cols = Math.min(Math.max(sh.getLastColumn(), 5), SESSION_HEADERS.length);
  var values = sh.getRange(2, 1, lastRow - 1, cols).getValues();
  var out = [];
  values.forEach(function (r, idx) {
    var id = str_(r[0]);
    if (!id) return;
    out.push({
      row: idx + 2,
      id: id,
      name: str_(r[1]) || id,
      status: str_(r[2]).toLowerCase() === 'arkib' ? 'arkib' : 'aktif',
      createdAt: str_(r[3]),
      archivedAt: str_(r[4]),
      kod: str_(r[5]),
      subjek: str_(r[6]),
      semester: str_(r[7]),
      mode: str_(r[8]),
      maxTime: r[9],
      totalMin: r[10],
      arahan: r.length > 11 ? String(r[11] == null ? '' : r[11]) : '',
      questionsJson: r.length > 12 && r[12] != null ? String(r[12]) : '',
      attemptCount: r.length > 13 ? r[13] : '',
      submissionCount: r.length > 14 ? r[14] : ''
    });
  });
  return out;
}

function findSessionById_(id) {
  var target = str_(id);
  if (!target) return null;
  var rows = readSessions_();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].id === target) return rows[i];
  }
  return null;
}

function getActiveSession_() {
  var settings = getSettings_();
  var id = str_(settings.active_session_id);
  var sessions = readSessions_();
  if (id) {
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].id === id) return sessions[i];
    }
  }
  for (var j = sessions.length - 1; j >= 0; j--) {
    if (sessions[j].status === 'aktif') return sessions[j];
  }
  return {
    id: id || 'sesi-1',
    name: 'Sesi 1',
    status: 'aktif',
    createdAt: '',
    archivedAt: '',
    kod: '',
    subjek: '',
    semester: '',
    mode: '',
    maxTime: '',
    totalMin: '',
    arahan: '',
    questionsJson: '',
    attemptCount: '',
    submissionCount: ''
  };
}

function sessionValues_(s) {
  return [
    s.id,
    s.name,
    s.status,
    s.createdAt || '',
    s.archivedAt || '',
    s.kod || '',
    s.subjek || '',
    s.semester || '',
    s.mode || '',
    s.maxTime == null ? '' : s.maxTime,
    s.totalMin == null ? '' : s.totalMin,
    s.arahan == null ? '' : s.arahan,
    s.questionsJson == null ? '' : s.questionsJson,
    s.attemptCount == null ? '' : s.attemptCount,
    s.submissionCount == null ? '' : s.submissionCount
  ];
}

function upsertSessionRecord_(record, rowNum) {
  var sh = sessionsSheet_();
  if (rowNum) sh.getRange(rowNum, 1, 1, SESSION_HEADERS.length).setValues([sessionValues_(record)]);
  else sh.appendRow(sessionValues_(record));
}

function nextSessionIdentity_(existingIds) {
  var max = 0;
  (existingIds || []).forEach(function (id) {
    var m = /^sesi-(\d+)$/i.exec(String(id || '').trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  var n = max + 1;
  while ((existingIds || []).indexOf('sesi-' + n) !== -1) n += 1;
  return { id: 'sesi-' + n, number: n };
}

function sessionListForUi_() {
  var active = getActiveSession_();
  var rows = readSessions_();
  if (!rows.length) {
    return [{ id: active.id, name: active.name, status: 'aktif', createdAt: active.createdAt || '', archivedAt: '' }];
  }
  var hasActive = false;
  rows.forEach(function (s) { if (s.id === active.id) hasActive = true; });
  if (!hasActive) rows.push(active);
  rows.sort(function (a, b) {
    var aActive = a.id === active.id ? 1 : 0;
    var bActive = b.id === active.id ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return rows.map(function (s) {
    return {
      id: s.id,
      name: s.name,
      status: s.id === active.id ? 'aktif' : s.status,
      createdAt: s.createdAt || '',
      archivedAt: s.archivedAt || ''
    };
  });
}

function listAttempts_() {
  var values = readAttemptRows_();
  var out = [];
  for (var i = 0; i < values.length; i++) out.push(attemptFromRow_(values, i));
  return out;
}

function attemptIsUsed_(value) {
  return isTrue_(value, false);
}

function countOpenAttemptsForSession_(sessionId) {
  var sid = str_(sessionId);
  var now = Date.now();
  var count = 0;
  listAttempts_().forEach(function (a) {
    var asid = a.sessionId || sid;
    if (asid !== sid) return;
    if (attemptIsUsed_(a.used)) return;
    var exp = Date.parse(a.expires);
    if (!isNaN(exp) && exp > now) count += 1;
  });
  return count;
}

function sessionInfo_(session) {
  var sid = session.id;
  var now = Date.now();
  var totalAttempts = 0;
  var openAttempts = 0;
  listAttempts_().forEach(function (a) {
    if ((a.sessionId || sid) !== sid) return;
    totalAttempts += 1;
    if (!attemptIsUsed_(a.used)) {
      var exp = Date.parse(a.expires);
      if (!isNaN(exp) && exp > now) openAttempts += 1;
    }
  });
  var subCount = 0;
  readSubmissions_().forEach(function (s) {
    if ((s.sessionId || sid) === sid) subCount += 1;
  });
  var questionCount = 0;
  try { questionCount = loadQuestions_().length; } catch (e) { questionCount = 0; }
  var studentCount = 0;
  try { studentCount = rosterList_().length; } catch (e) { studentCount = 0; }
  return {
    id: session.id,
    name: session.name,
    status: session.status || 'aktif',
    createdAt: session.createdAt || '',
    archivedAt: session.archivedAt || '',
    activeAttempts: openAttempts,
    attemptCount: totalAttempts,
    submissionCount: subCount,
    questionCount: questionCount,
    studentCount: studentCount
  };
}

function updateSessionSnapshotFor_(sessionId, cfg, questions) {
  var row = null;
  readSessions_().forEach(function (s) {
    if (s.id === sessionId) row = s.row;
  });
  if (!row) return;
  var mode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
  var maxTime = parseInt(cfg.max_time, 10) > 0 ? parseInt(cfg.max_time, 10) : 180;
  var totalMin = parseInt(cfg.total_min, 10) > 0 ? parseInt(cfg.total_min, 10) : DEFAULT_TOTAL_MIN;
  sessionsSheet_().getRange(row, 6, 1, 8).setValues([[
    str_(cfg.kod),
    str_(cfg.subjek),
    str_(cfg.semester),
    mode,
    maxTime,
    totalMin,
    resolveArahan_(cfg),
    JSON.stringify(questions || [])
  ]]);
}

function isoText_(value) {
  if (value instanceof Date) {
    try { return value.toISOString(); } catch (e) { return ''; }
  }
  return str_(value);
}

function numOrNull_(value) {
  if (value === null || value === undefined || value === '') return null;
  var n = Number(value);
  return isNaN(n) ? null : n;
}

function readSubmissions_() {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.SUBMISSIONS);
  if (!sh || sh.getLastRow() < 2) return [];
  var lastRow = sh.getLastRow();
  var cols = Math.min(Math.max(sh.getLastColumn(), 14), SUBMISSION_HEADERS.length);
  var values = sh.getRange(2, 1, lastRow - 1, cols).getValues();
  var out = [];
  values.forEach(function (r, idx) {
    var token = str_(r[1]);
    var matric = str_(r[2]);
    if (!token && !matric && !str_(r[0])) return;
    out.push({
      row: idx + 2,
      submittedAt: isoText_(r[0]),
      token: token,
      matric: matric.toUpperCase(),
      name: str_(r[3]),
      className: str_(r[4]),
      kod: str_(r[5]),
      subject: str_(r[6]),
      semester: str_(r[7]),
      score: numOrNull_(r[8]),
      percentage: numOrNull_(r[9]),
      correct: numOrNull_(r[10]),
      incorrect: numOrNull_(r[11]),
      time: str_(r[12]),
      detailsJson: r[13] == null ? '' : String(r[13]),
      sessionId: r.length > 14 ? str_(r[14]) : '',
      mode: r.length > 15 ? str_(r[15]).toLowerCase() : ''
    });
  });
  return out;
}

function parseDetailsRaw_(raw) {
  var text = String(raw == null ? '' : raw);
  if (!text || text === 'LEGACY_UNVERIFIED') return [];
  try {
    var parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.details)) return parsed.details;
    return [];
  } catch (e) {
    return [];
  }
}

function parseSnapshotQuestions_(raw) {
  var text = String(raw == null ? '' : raw);
  if (!text) return [];
  try {
    var parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(function (q) {
      return q && typeof q === 'object' && Array.isArray(q.options);
    });
  } catch (e) {
    return [];
  }
}

function submissionSummary_(s) {
  var correct = s.correct == null ? 0 : s.correct;
  var incorrect = s.incorrect == null ? 0 : s.incorrect;
  var legacy = s.detailsJson === 'LEGACY_UNVERIFIED';
  return {
    id: s.row,
    row: s.row,
    token: s.token,
    submittedAt: s.submittedAt,
    matric: s.matric,
    name: s.name,
    className: s.className,
    kod: s.kod,
    subject: s.subject,
    semester: s.semester,
    score: s.score,
    percentage: s.percentage,
    correct: s.correct,
    incorrect: s.incorrect,
    total: correct + incorrect,
    time: s.time,
    sessionId: s.sessionId,
    mode: s.mode,
    legacy: legacy,
    hasDetails: !legacy && parseDetailsRaw_(s.detailsJson).length > 0
  };
}

/* ========================= Admin: Soalan & Keputusan ====================== */

function normalizeQuestionsInput_(input) {
  if (!Array.isArray(input)) return err_('Senarai soalan tidak sah.');
  if (input.length > MAX_QUESTIONS) return err_('Bilangan soalan melebihi had ' + MAX_QUESTIONS + '.');
  var clean = [];
  for (var i = 0; i < input.length; i++) {
    var r = input[i] || {};
    var q = str_(r.q != null ? r.q : r.soalan).replace(/\r\n?/g, '\n');
    var rawOptions = Array.isArray(r.options)
      ? r.options
      : [r.pilihan_1, r.pilihan_2, r.pilihan_3, r.pilihan_4];
    var options = [0, 1, 2, 3].map(function (j) { return str_(rawOptions[j]); });
    var correct = parseInt(r.correct != null ? r.correct : r.jawapan, 10);
    var explanation = str_(r.explanation != null ? r.explanation : r.keterangan).replace(/\r\n?/g, '\n');
    var no = i + 1;
    if (!q) return err_('Soalan ' + no + ': teks soalan diperlukan.');
    if (q.length > 2000) return err_('Soalan ' + no + ': teks soalan terlalu panjang.');
    for (var oi = 0; oi < 4; oi++) {
      if (!options[oi]) return err_('Soalan ' + no + ': pilihan ' + (oi + 1) + ' diperlukan.');
      if (options[oi].length > 500) return err_('Soalan ' + no + ': pilihan ' + (oi + 1) + ' terlalu panjang.');
    }
    if (isNaN(correct) || correct < 0 || correct > 3) return err_('Soalan ' + no + ': jawapan betul mesti 1 hingga 4.');
    if (explanation.length > 2000) return err_('Soalan ' + no + ': keterangan terlalu panjang.');
    clean.push({ q: q, options: options, correct: correct, explanation: explanation });
  }
  return ok_({ questions: clean });
}

function adminGetQuestions_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var active = getActiveSession_();
  var questions = loadQuestions_();
  return ok_({
    questions: questions,
    questionCount: questions.length,
    activeAttempts: countOpenAttemptsForSession_(active.id),
    session: sessionInfo_(active)
  });
}

function adminSaveQuestions_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var normalized = normalizeQuestionsInput_(data && data.questions);
  if (!normalized.ok) return normalized;
  var clean = normalized.questions;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var active = getActiveSession_();
    if (countOpenAttemptsForSession_(active.id) > 0) {
      return err_('Tidak boleh mengubah soalan semasa masih ada percubaan aktif dalam sesi ini. Tunggu percubaan tamat atau arkibkan sesi.', 'ACTIVE_ATTEMPTS');
    }
    var ss = getSpreadsheet_();
    var sh = ensureSheet_(ss, SHEETS.QUESTIONS, QUESTION_HEADERS);
    var lastRow = Math.max(sh.getLastRow(), 1);
    if (lastRow >= 2) sh.getRange(2, 1, lastRow - 1, QUESTION_HEADERS.length).clearContent();
    if (clean.length) {
      var rows = clean.map(function (q) {
        return [q.q, q.options[0], q.options[1], q.options[2], q.options[3], q.correct + 1, q.explanation];
      });
      sh.getRange(2, 1, rows.length, QUESTION_HEADERS.length).setValues(rows);
    }
    var cfg = getConfig_();
    updateSessionSnapshotFor_(active.id, cfg, clean);
    return ok_({ questions: loadQuestions_(), questionCount: clean.length, session: sessionInfo_(active) });
  } finally {
    lock.releaseLock();
  }
}

function adminResults_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var active = getActiveSession_();
  var activeId = active.id;
  var sessions = sessionListForUi_();
  var requested = str_(data && data.sessionId);
  if (!requested) requested = activeId;
  if (requested !== 'all') {
    var found = false;
    sessions.forEach(function (s) { if (s.id === requested) found = true; });
    if (!found) requested = activeId;
  }
  var list = [];
  readSubmissions_().forEach(function (s) {
    var sid = s.sessionId || activeId;
    if (requested !== 'all' && sid !== requested) return;
    var summary = submissionSummary_(s);
    summary.sessionId = sid;
    list.push(summary);
  });
  return ok_({
    sessions: sessions,
    activeSessionId: activeId,
    sessionId: requested,
    submissions: list,
    serverTime: new Date().toISOString()
  });
}

function adminResultDetail_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var row = parseInt(data && data.row, 10);
  if (isNaN(row) || row < 2) return err_('Rekod keputusan tidak sah.');
  var active = getActiveSession_();
  var sub = null;
  readSubmissions_().forEach(function (s) {
    if (s.row === row) sub = s;
  });
  if (!sub) return err_('Rekod keputusan tidak dijumpai.');
  var sid = sub.sessionId || active.id;
  var sessionRecord = findSessionById_(sid);
  var snapshot = sessionRecord ? parseSnapshotQuestions_(sessionRecord.questionsJson) : [];
  var rawDetails = parseDetailsRaw_(sub.detailsJson);
  var details = rawDetails.map(function (d, idx) {
    var qi = parseInt(d && d.q, 10);
    if (isNaN(qi)) qi = idx;
    var snap = snapshot[qi] || null;
    var opts = Array.isArray(d && d.options) && d.options.length
      ? d.options.map(str_)
      : (snap && Array.isArray(snap.options) ? snap.options.map(str_) : []);
    var sel = d && d.selected !== null && d.selected !== undefined && d.selected !== ''
      ? parseInt(d.selected, 10)
      : null;
    var cor = d && d.correct !== null && d.correct !== undefined && d.correct !== ''
      ? parseInt(d.correct, 10)
      : (snap && snap.correct !== undefined && snap.correct !== null ? parseInt(snap.correct, 10) : null);
    var selectedIdx = (sel === null || isNaN(sel)) ? null : sel;
    var correctIdx = (cor === null || isNaN(cor)) ? null : cor;
    var isCorrect = d && typeof d.isCorrect === 'boolean'
      ? d.isCorrect
      : (selectedIdx !== null && correctIdx !== null && selectedIdx === correctIdx);
    return {
      q: qi,
      question: str_(d && (d.question || d.qText || d.soalan)) || (snap ? str_(snap.q) : ''),
      options: opts,
      selected: selectedIdx,
      correct: correctIdx,
      isCorrect: isCorrect,
      explanation: str_(d && d.explanation) || (snap ? str_(snap.explanation) : '')
    };
  });
  var summary = submissionSummary_(sub);
  summary.sessionId = sid;
  return ok_({ submission: summary, details: details });
}

function adminArchiveSession_(data) {
  var auth = requireAdmin_(data);
  if (!auth.ok) return auth;
  var newNameInput = str_(data && data.newName);
  if (newNameInput.length > 80) return err_('Nama sesi baharu terlalu panjang (maksimum 80 aksara).');
  var force = isTrue_(data && data.force, false);

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = getSpreadsheet_();
    sessionsSheet_();
    var cfg = getConfig_();
    var active = getActiveSession_();
    var now = Date.now();
    var nowIso = new Date(now).toISOString();
    var attempts = listAttempts_();
    var openAttempts = [];
    var untaggedAttemptRows = [];
    var oldAttemptCount = 0;
    var attemptsSh = getSheet_(SHEETS.ATTEMPTS);
    attempts.forEach(function (a) {
      if ((a.sessionId || active.id) !== active.id) return;
      oldAttemptCount += 1;
      if (!a.sessionId) untaggedAttemptRows.push(a.row);
      if (!attemptIsUsed_(a.used)) {
        var exp = Date.parse(a.expires);
        if (!isNaN(exp) && exp > now) openAttempts.push(a);
      }
    });
    if (openAttempts.length && !force) {
      return err_(
        'Masih ada ' + openAttempts.length + ' percubaan aktif dalam sesi ini. Sahkan untuk menamatkan percubaan tersebut tanpa markah sebelum mengarkibkan sesi.',
        'ACTIVE_ATTEMPTS'
      );
    }

    var subs = readSubmissions_();
    var oldSubmissionCount = 0;
    subs.forEach(function (s) {
      if ((s.sessionId || active.id) === active.id) oldSubmissionCount += 1;
    });

    if (openAttempts.length) {
      openAttempts.forEach(function (a) {
        attemptsSh.getRange(a.row, 6, 1, 2).setValues([[true, '']]);
      });
    }
    // Pin any legacy rows without session_id to the session being archived so
    // they can never block a retake in the new session.
    untaggedAttemptRows.forEach(function (row) {
      attemptsSh.getRange(row, 8).setValue(active.id);
    });
    readSubmissions_().forEach(function (s) {
      if (!s.sessionId) getSheet_(SHEETS.SUBMISSIONS).getRange(s.row, 15).setValue(active.id);
    });

    var questions = loadQuestions_();
    var sessionsBefore = readSessions_();
    var oldRow = null;
    sessionsBefore.forEach(function (s) { if (s.id === active.id) oldRow = s; });
    var cfgMode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
    var oldSession = {
      id: active.id,
      name: active.name,
      status: 'arkib',
      createdAt: active.createdAt || nowIso,
      archivedAt: nowIso,
      kod: str_(cfg.kod),
      subjek: str_(cfg.subjek),
      semester: str_(cfg.semester),
      mode: cfgMode,
      maxTime: parseInt(cfg.max_time, 10) > 0 ? parseInt(cfg.max_time, 10) : 180,
      totalMin: parseInt(cfg.total_min, 10) > 0 ? parseInt(cfg.total_min, 10) : DEFAULT_TOTAL_MIN,
      arahan: resolveArahan_(cfg),
      questionsJson: JSON.stringify(questions),
      attemptCount: oldAttemptCount,
      submissionCount: oldSubmissionCount
    };
    upsertSessionRecord_(oldSession, oldRow ? oldRow.row : null);

    var ids = sessionsBefore.map(function (s) { return s.id; });
    if (ids.indexOf(active.id) === -1) ids.push(active.id);
    var next = nextSessionIdentity_(ids);
    var newName = newNameInput || ('Sesi ' + next.number);
    var newSession = {
      id: next.id,
      name: newName,
      status: 'aktif',
      createdAt: nowIso,
      archivedAt: '',
      kod: str_(cfg.kod),
      subjek: str_(cfg.subjek),
      semester: str_(cfg.semester),
      mode: cfgMode,
      maxTime: oldSession.maxTime,
      totalMin: oldSession.totalMin,
      arahan: resolveArahan_(cfg),
      questionsJson: '[]',
      attemptCount: 0,
      submissionCount: 0
    };
    upsertSessionRecord_(newSession, null);

    // New session starts with a fresh (empty) question set.
    var qSh = getSheet_(SHEETS.QUESTIONS);
    var qLast = qSh.getLastRow();
    if (qLast >= 2) qSh.getRange(2, 1, qLast - 1, QUESTION_HEADERS.length).clearContent();

    var settingsSh = ensureSheet_(ss, SHEETS.SETTINGS, ['key', 'value']);
    writeSetting_(settingsSh, 'active_session_id', newSession.id);

    return ok_({
      archived: { id: oldSession.id, name: oldSession.name, status: 'arkib', archivedAt: nowIso },
      session: sessionInfo_(newSession),
      activeAttemptsTerminated: openAttempts.length,
      questionCount: 0
    });
  } finally {
    lock.releaseLock();
  }
}

/* =============================== Validation =============================== */

function requireAccess_(data) {
  var matric = String(data.matric || '').trim().toUpperCase();
  var code = String(data.code || '').trim();
  if (!matric) return err_('Nombor matrik diperlukan.');
  if (!code) return err_('Kod akses diperlukan.');

  var settings = getSettings_();
  var codeMode = String(settings.code_mode || 'shared').trim().toLowerCase();
  var roster = loadRoster_();
  var student = roster[matric] || null;

  // Per-student codes (optional mode, kept for flexibility).
  if (codeMode === 'per_student') {
    if (!student) return err_('Matrik tidak didaftarkan.');
    if (!isActive_(student.active)) return err_('Akaun pelajar tidak aktif.');
    if (!student.code) return err_('Kod akses belum ditetapkan untuk matrik ini.');
    if (student.code !== code) return err_('Kod akses tidak sah.');
    return ok_({ student: student });
  }

  // Shared code mode (default): one code for the whole class, roster is the allowlist.
  var expected = String(settings.access_code == null ? '' : settings.access_code).trim();
  if (!expected) return err_('Kod akses bersama belum ditetapkan dalam tab Settings.');
  if (code !== expected) return err_('Kod akses tidak sah.');

  if (!student) {
    if (isTrue_(settings.require_roster, true)) return err_('Matrik tidak didaftarkan.');
    // Optional self-registration fallback. Off unless require_roster is explicitly false.
    student = {
      matric: matric,
      name: String(data.name || '').trim(),
      className: String(data.className || '').trim(),
      code: '',
      active: 'ya'
    };
  }
  if (!isActive_(student.active)) return err_('Akaun pelajar tidak aktif.');
  return ok_({ student: student });
}

function isActive_(value) {
  var v = String(value == null ? '' : value).trim().toLowerCase();
  return v === '' || v === 'ya' || v === 'yes' || v === 'true' || v === '1';
}

function isTrue_(value, defaultValue) {
  var v = String(value == null ? '' : value).trim().toLowerCase();
  if (v === '') return !!defaultValue;
  return v === 'ya' || v === 'yes' || v === 'true' || v === '1';
}

/* ================================= Sheets ================================= */

function getConfig_() {
  var sh = getSheet_(SHEETS.CONFIG);
  var values = sh.getDataRange().getValues();
  var cfg = {};
  if (values.length < 2) return cfg;
  var headers = values[0].map(function (h) {
    return String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, '_');
  });
  var row = values[1] || [];
  headers.forEach(function (h, i) { if (h) cfg[h] = row[i]; });
  return cfg;
}

function loadQuestions_() {
  var sh = getSheet_(SHEETS.QUESTIONS);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  var cols = Math.min(Math.max(sh.getLastColumn(), 5), 7);
  var values = sh.getRange(2, 1, lastRow - 1, cols).getValues();
  var out = [];
  values.forEach(function (r) {
    var q = String(r[0] == null ? '' : r[0]).trim();
    var options = [r[1], r[2], r[3], r[4]].map(function (v) {
      return String(v == null ? '' : v).trim();
    });
    var correct = parseInt(r[5], 10);
    var explanation = String(r[6] == null ? '' : r[6]).trim();
    if (!q || options.some(function (o) { return !o; })) return;
    if (isNaN(correct) || correct < 1 || correct > 4) return;
    out.push({ q: q, options: options, correct: correct - 1, explanation: explanation });
  });
  return out;
}

function loadRoster_() {
  var sh = getSheet_(SHEETS.ROSTER);
  var lastRow = sh.getLastRow();
  var map = {};
  if (lastRow < 2) return map;
  var cols = Math.min(sh.getLastColumn(), 5);
  if (cols < 4) return map;
  var values = sh.getRange(2, 1, lastRow - 1, cols).getValues();
  values.forEach(function (r) {
    var matric = String(r[0] == null ? '' : r[0]).trim().toUpperCase();
    if (!matric) return;
    map[matric] = {
      matric: matric,
      name: String(r[1] == null ? '' : r[1]).trim(),
      className: String(r[2] == null ? '' : r[2]).trim(),
      code: String(r[3] == null ? '' : r[3]).trim(),
      active: cols >= 5 ? String(r[4] == null ? '' : r[4]).trim() : ''
    };
  });
  return map;
}

function readAttemptRows_() {
  var sh = getSheet_(SHEETS.ATTEMPTS);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  var cols = Math.min(Math.max(sh.getLastColumn(), 5), ATTEMPT_HEADERS.length);
  if (cols < 5) return [];
  return sh.getRange(2, 1, lastRow - 1, cols).getValues();
}

function attemptFromRow_(values, i) {
  var row = values[i];
  return {
    row: i + 2,
    token: str_(row[0]),
    matric: str_(row[1]),
    start: row[2],
    expires: row[3],
    order: row[4],
    used: row[5],
    score: row[6],
    sessionId: row.length > 7 ? str_(row[7]) : ''
  };
}

function findAttemptByToken_(token) {
  var values = readAttemptRows_();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) === token) return attemptFromRow_(values, i);
  }
  return null;
}

function findAttemptByMatric_(matric, sessionId) {
  var values = readAttemptRows_();
  var target = str_(sessionId);
  var found = null;
  for (var i = 0; i < values.length; i++) {
    if (str_(values[i][1]).toUpperCase() !== matric) continue;
    var rowSession = values[i].length > 7 ? str_(values[i][7]) : '';
    // Rows without a session_id are legacy rows that belong to the active session.
    if (target && rowSession && rowSession !== target) continue;
    found = attemptFromRow_(values, i);
  }
  return found;
}

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Spreadsheet tidak dijumpai. Tetapkan SPREADSHEET_ID dalam Script Properties.');
  return ss;
}

function getSheet_(name) {
  var sh = getSpreadsheet_().getSheetByName(name);
  if (!sh) throw new Error('Tab "' + name + '" tidak dijumpai.');
  return sh;
}

function getSettings_() {
  var sh = getSpreadsheet_().getSheetByName(SHEETS.SETTINGS);
  if (!sh) return {};
  var values = sh.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] == null ? '' : values[i][0]).trim().toLowerCase().replace(/\s+/g, '_');
    if (key) map[key] = values[i][1];
  }
  return map;
}

/* =============================== Helpers ================================== */

function sanitizeQuestions_(questions, mode) {
  return questions.map(function (q, i) {
    var item = { id: i, q: q.q, options: q.options.slice() };
    if (mode !== 'exam') {
      item.correct = q.correct;
      item.explanation = q.explanation;
    }
    return item;
  });
}

function publicConfig_(cfg) {
  return {
    kod: str_(cfg.kod),
    subjek: str_(cfg.subjek),
    semester: str_(cfg.semester),
    maxTime: parseInt(cfg.max_time, 10) || 180,
    totalMin: parseInt(cfg.total_min, 10) || DEFAULT_TOTAL_MIN,
    arahan: resolveArahan_(cfg),
    mode: String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice'
  };
}

function parseAnswers_(raw) {
  var out = {};
  if (Array.isArray(raw)) {
    raw.forEach(function (a) {
      var q = parseInt(a && a.q, 10);
      if (isNaN(q)) return;
      var s = a ? a.selected : null;
      out[q] = (s === null || s === undefined || s === '') ? null : parseInt(s, 10);
    });
    return out;
  }
  var text = String(raw == null ? '' : raw).trim();
  if (!text) return out;
  text.split(',').forEach(function (pair) {
    var parts = pair.split(':');
    var q = parseInt(parts[0], 10);
    if (isNaN(q)) return;
    var s = parseInt(parts[1], 10);
    out[q] = (isNaN(s) || s < 0) ? null : s;
  });
  return out;
}

function safeParse_(value) {
  try {
    var parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// Prevents CSV/formula injection when student-supplied strings are written to Sheets.
function safeCell_(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  var s = String(value == null ? '' : value);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function shuffle_(n) {
  var a = [];
  for (var i = 0; i < n; i++) a.push(i);
  for (var j = a.length - 1; j > 0; j--) {
    var k = Math.floor(Math.random() * (j + 1));
    var t = a[j];
    a[j] = a[k];
    a[k] = t;
  }
  return a;
}

function jsonp_(obj, callback) {
  // Escape HTML-significant characters so a question containing </script>
  // cannot break out of a JSONP <script> tag in the browser.
  var body = JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  var cb = String(callback || '').replace(/[^A-Za-z0-9_.$]/g, '').slice(0, 64);
  if (cb) {
    return ContentService.createTextOutput(cb + '(' + body + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(body)
    .setMimeType(ContentService.MimeType.JSON);
}

function ok_(extra) {
  var out = { ok: true };
  if (extra) {
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) out[k] = extra[k];
    }
  }
  return out;
}

function err_(message, code) {
  var out = { ok: false, error: String(message) };
  if (code) out.code = code;
  return out;
}

function msg_(err) {
  return err && err.message ? err.message : String(err);
}

/* ============================ One-time setup ============================== */

function setupTestData() {
  var ss = getSpreadsheet_();
  ensureSheet_(ss, SHEETS.SETTINGS, ['key', 'value']);
  ensureSheet_(ss, SHEETS.ROSTER, ['matric', 'name', 'className', 'code', 'active']);
  ensureSheet_(ss, SHEETS.QUESTIONS, QUESTION_HEADERS);
  ensureSheet_(ss, SHEETS.ATTEMPTS, ATTEMPT_HEADERS);
  ensureSheet_(ss, SHEETS.SUBMISSIONS, SUBMISSION_HEADERS);
  ensureSheet_(ss, SHEETS.SESSIONS, SESSION_HEADERS);

  var settings = ss.getSheetByName(SHEETS.SETTINGS);
  ensureSettingValue_(settings, 'access_code', '');
  ensureSettingValue_(settings, 'code_mode', 'shared');
  ensureSettingValue_(settings, 'require_roster', 'ya');
  ensureConfigColumns_(ss);
  ensureActiveSessionSetup_(ss, settings);

  var adminNote = getAdminPassword_()
    ? ''
    : ' Tetapkan ADMIN_PASSWORD dalam Project Settings > Script Properties untuk panel admin.';
  var message = 'Siap. Migrasi v2 selesai: tab Sesi, lajur arahan/session_id/mode dan sesi aktif telah disediakan. '
    + 'Guna panel admin (/#/admin) untuk mengurus Konfigurasi, Soalan, Pelajar, Tetapan Akses dan Keputusan.'
    + adminNote;
  try {
    SpreadsheetApp.getUi().alert(message);
  } catch (e) {
    Logger.log(message);
  }
}

function ensureActiveSessionSetup_(ss, settingsSh) {
  var settings = getSettings_();
  var activeId = str_(settings.active_session_id);
  var sessions = readSessions_();
  var active = null;

  if (activeId) {
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].id === activeId && sessions[i].status === 'aktif') active = sessions[i];
    }
  }
  if (!active && !activeId) {
    for (var j = sessions.length - 1; j >= 0; j--) {
      if (sessions[j].status === 'aktif') { active = sessions[j]; break; }
    }
  }

  var cfg = getConfig_();
  var questions = loadQuestions_();
  if (!active) {
    var ids = sessions.map(function (s) { return s.id; });
    var next = nextSessionIdentity_(ids);
    var nowIso = new Date().toISOString();
    var mode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
    var record = {
      id: next.id,
      name: 'Sesi ' + next.number,
      status: 'aktif',
      createdAt: nowIso,
      archivedAt: '',
      kod: str_(cfg.kod),
      subjek: str_(cfg.subjek),
      semester: str_(cfg.semester),
      mode: mode,
      maxTime: parseInt(cfg.max_time, 10) > 0 ? parseInt(cfg.max_time, 10) : 180,
      totalMin: parseInt(cfg.total_min, 10) > 0 ? parseInt(cfg.total_min, 10) : DEFAULT_TOTAL_MIN,
      arahan: resolveArahan_(cfg),
      questionsJson: JSON.stringify(questions),
      attemptCount: 0,
      submissionCount: 0
    };
    upsertSessionRecord_(record, null);
    active = record;
  }
  writeSetting_(settingsSh, 'active_session_id', active.id);
  updateSessionSnapshotFor_(active.id, cfg, questions);
  tagBlankAttemptSessions_(active.id);
  tagBlankSubmissionSessions_(active.id);
}

function tagBlankAttemptSessions_(sessionId) {
  var sh = getSheet_(SHEETS.ATTEMPTS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var range = sh.getRange(2, 8, last - 1, 1);
  var vals = range.getValues();
  var changed = false;
  for (var i = 0; i < vals.length; i++) {
    if (str_(vals[i][0]) === '') {
      vals[i][0] = sessionId;
      changed = true;
    }
  }
  if (changed) range.setValues(vals);
}

function tagBlankSubmissionSessions_(sessionId) {
  var sh = getSheet_(SHEETS.SUBMISSIONS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var range = sh.getRange(2, 15, last - 1, 1);
  var vals = range.getValues();
  var changed = false;
  for (var i = 0; i < vals.length; i++) {
    if (str_(vals[i][0]) === '') {
      vals[i][0] = sessionId;
      changed = true;
    }
  }
  if (changed) range.setValues(vals);
}

function ensureSettingValue_(sh, key, defaultValue) {
  var lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    var values = sh.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var i = 0; i < values.length; i++) {
      var k = String(values[i][0] == null ? '' : values[i][0]).trim().toLowerCase().replace(/\s+/g, '_');
      if (k === key) return;
    }
  }
  sh.appendRow([key, defaultValue]);
}

function ensureConfigColumns_(ss) {
  var sh = ss.getSheetByName(SHEETS.CONFIG);
  if (!sh) return;
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, '_');
  });
  var defaults = [
    ['mode', 'practice'],
    ['total_min', DEFAULT_TOTAL_MIN],
    ['arahan', DEFAULT_ARAHAN]
  ];
  defaults.forEach(function (pair) {
    if (headers.indexOf(pair[0]) === -1) {
      var col = sh.getLastColumn() + 1;
      sh.getRange(1, col).setValue(pair[0]).setFontWeight('bold');
      sh.getRange(2, col).setValue(pair[1]);
      headers.push(pair[0]);
    }
  });
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  var needsHeader = headers.some(function (h, i) {
    return String(current[i] == null ? '' : current[i]).trim() === '';
  });
  if (needsHeader) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
