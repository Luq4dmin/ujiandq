/**
 * UJIAN DTP — Apps Script backend (v1.2.0)
 *
 * Bound to the exam spreadsheet. Reads private tabs and acts as the
 * authoritative grader. The browser never needs the answer key.
 *
 * Tabs required (names are configurable in SHEETS below):
 *   Config      — published, display values (kod, subjek, semester, max_time, mode, total_min, link_gdrive)
 *   Settings    — PRIVATE, key | value (access_code, code_mode, require_roster)
 *   Soalan      — PRIVATE, questions INCLUDING jawapan/keterangan
 *   Roster      — PRIVATE, matric | name | className | code | active
 *   Attempts    — PRIVATE, one row per started attempt
 *   Submissions — PRIVATE, one row per submitted attempt
 *
 * Deploy: Deploy > New deployment > Web app
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * Panel admin (/#/admin) menggunakan Script Properties:
 *   ADMIN_PASSWORD — kata laluan admin/lecturer (tetapkan di Project Settings > Script Properties)
 *   ADMIN_SESSIONS — dikendalikan automatik oleh backend (token sesi 4 jam, maks 20 sesi)
 *
 * Lihat README.md untuk langkah pemasangan, migrasi dan penggunaan.
 */

const SHEETS = {
  CONFIG: 'Config',
  SETTINGS: 'Settings',
  QUESTIONS: 'Soalan',
  ROSTER: 'Roster',
  ATTEMPTS: 'Attempts',
  SUBMISSIONS: 'Submissions'
};

const MAX_TOTAL_MARKS = 20;
const SUBMIT_GRACE_MS = 2 * 60 * 1000; // 2 min grace for the submit request itself
const DEFAULT_TOTAL_MIN = 120;
const VERSION = '1.2.0';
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

  var student = access.student;
  var matric = student.matric;
  var now = Date.now();
  var totalMin = parseInt(cfg.total_min, 10);
  if (isNaN(totalMin) || totalMin <= 0) totalMin = DEFAULT_TOTAL_MIN;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var existing = findAttemptByMatric_(matric);
    if (existing) {
      var exp = Date.parse(existing.expires);
      if (!existing.used && !isNaN(exp) && exp > now) {
        // Resume an attempt that was started but not submitted.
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
      token, matric, new Date(now).toISOString(), expires, JSON.stringify(newOrder), false, ''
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
    var attempt = findAttemptByToken_(token);
    if (!attempt) return err_('Token percubaan tidak sah.');
    if (String(attempt.matric || '').trim().toUpperCase() !== matric) return err_('Token bukan milik matrik ini.');
    if (attempt.used) return err_('Percubaan ini telah dihantar.');

    var now = Date.now();
    var exp = Date.parse(attempt.expires);
    if (!isNaN(exp) && now > exp + SUBMIT_GRACE_MS) return err_('Masa percubaan telah tamat.');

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
      safeCell_(data.kod || ''),
      safeCell_(data.subject || ''),
      safeCell_(data.semester || ''),
      score,
      percentage,
      correctCount,
      total - correctCount,
      safeCell_(timeText),
      safeCell_(JSON.stringify(details))
    ]);

    var cfg = getConfig_();
    var mode = String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice';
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
  getSheet_(SHEETS.SUBMISSIONS).appendRow([
    new Date().toISOString(),
    'legacy',
    safeCell_(matric),
    safeCell_(data.name || ''),
    safeCell_(data.className || ''),
    safeCell_(data.kod || ''),
    safeCell_(data.subject || ''),
    safeCell_(data.semester || ''),
    isNaN(score) ? '' : score,
    isNaN(pct) ? '' : pct,
    safeCell_(data.correct == null ? '' : data.correct),
    safeCell_(data.incorrect == null ? '' : data.incorrect),
    safeCell_(data.time || ''),
    safeCell_('LEGACY_UNVERIFIED')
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
  return {
    kod: String(cfg.kod == null ? '' : cfg.kod).trim(),
    subjek: String(cfg.subjek == null ? '' : cfg.subjek).trim(),
    semester: String(cfg.semester == null ? '' : cfg.semester).trim(),
    max_time: parseInt(cfg.max_time, 10) > 0 ? parseInt(cfg.max_time, 10) : 180,
    total_min: parseInt(cfg.total_min, 10) > 0 ? parseInt(cfg.total_min, 10) : DEFAULT_TOTAL_MIN,
    mode: String(cfg.mode || 'practice').trim().toLowerCase() === 'exam' ? 'exam' : 'practice',
    link_gdrive: String(cfg.link_gdrive == null ? '' : cfg.link_gdrive).trim(),
    link_sheets: String(cfg.link_sheets == null ? '' : cfg.link_sheets).trim()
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
  return ok_({
    config: adminConfigFrom_(getConfig_()),
    settings: adminSettingsFrom_(getSettings_()),
    roster: rosterList_(),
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
    var fields = ['kod', 'subjek', 'semester', 'max_time', 'total_min', 'mode', 'link_gdrive', 'link_sheets'];
    fields.forEach(function (field) {
      var col = headers.indexOf(field);
      if (col === -1) {
        col = headers.length;
        headers.push(field);
        sh.getRange(1, col + 1).setValue(field).setFontWeight('bold');
      }
      sh.getRange(2, col + 1).setValue(clean[field]);
    });
    return ok_({ config: clean });
  } finally {
    lock.releaseLock();
  }
}

function normalizeAdminConfig_(input) {
  var kod = String(input.kod == null ? '' : input.kod).trim();
  var subjek = String(input.subjek == null ? '' : input.subjek).trim();
  var semester = String(input.semester == null ? '' : input.semester).trim();
  var maxTime = parseInt(input.max_time, 10);
  var totalMin = parseInt(input.total_min, 10);
  var mode = String(input.mode || 'practice').trim().toLowerCase();
  var gdrive = String(input.link_gdrive == null ? '' : input.link_gdrive).trim();
  var sheets = String(input.link_sheets == null ? '' : input.link_sheets).trim();

  if (!kod) return err_('Kod subjek diperlukan.');
  if (kod.length > 30) return err_('Kod subjek terlalu panjang.');
  if (!subjek) return err_('Nama subjek diperlukan.');
  if (subjek.length > 120) return err_('Nama subjek terlalu panjang.');
  if (!semester) return err_('Semester diperlukan.');
  if (semester.length > 120) return err_('Semester terlalu panjang.');
  if (isNaN(maxTime) || maxTime < 10 || maxTime > 3600) return err_('Had masa soalan mesti antara 10 hingga 3600 saat.');
  if (isNaN(totalMin) || totalMin < 1 || totalMin > 600) return err_('Had masa keseluruhan mesti antara 1 hingga 600 minit.');
  if (mode !== 'practice' && mode !== 'exam') return err_('Mod mesti practice atau exam.');
  if (gdrive && !/^https?:\/\//i.test(gdrive)) return err_('Pautan Google Drive mesti bermula dengan http(s)://');
  if (sheets && !/^https?:\/\//i.test(sheets)) return err_('Pautan backend mesti bermula dengan http(s)://');
  if (gdrive.length > 500 || sheets.length > 500) return err_('Pautan terlalu panjang.');

  return ok_({
    config: {
      kod: kod,
      subjek: subjek,
      semester: semester,
      max_time: maxTime,
      total_min: totalMin,
      mode: mode,
      link_gdrive: gdrive,
      link_sheets: sheets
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
  var cols = Math.min(sh.getLastColumn(), 7);
  if (cols < 5) return [];
  return sh.getRange(2, 1, lastRow - 1, cols).getValues();
}

function attemptFromRow_(values, i) {
  var row = values[i];
  return {
    row: i + 2,
    token: String(row[0]),
    matric: String(row[1]),
    start: row[2],
    expires: row[3],
    order: row[4],
    used: row[5],
    score: row[6]
  };
}

function findAttemptByToken_(token) {
  var values = readAttemptRows_();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) === token) return attemptFromRow_(values, i);
  }
  return null;
}

function findAttemptByMatric_(matric) {
  var values = readAttemptRows_();
  var found = null;
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][1]).trim().toUpperCase() === matric) {
      found = attemptFromRow_(values, i);
    }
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
    kod: String(cfg.kod == null ? '' : cfg.kod).trim(),
    subjek: String(cfg.subjek == null ? '' : cfg.subjek).trim(),
    semester: String(cfg.semester == null ? '' : cfg.semester).trim(),
    maxTime: parseInt(cfg.max_time, 10) || 180,
    totalMin: parseInt(cfg.total_min, 10) || DEFAULT_TOTAL_MIN,
    driveLink: String(cfg.link_gdrive == null ? '' : cfg.link_gdrive).trim(),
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
  ensureSheet_(ss, SHEETS.ATTEMPTS, ['token', 'matric', 'start', 'expires', 'orderJson', 'used', 'score']);
  ensureSheet_(ss, SHEETS.SUBMISSIONS, [
    'submittedAt', 'token', 'matric', 'name', 'className', 'kod', 'subject', 'semester',
    'score', 'percentage', 'correct', 'incorrect', 'time', 'detailsJson'
  ]);

  var settings = ss.getSheetByName(SHEETS.SETTINGS);
  ensureSettingValue_(settings, 'access_code', '');
  ensureSettingValue_(settings, 'code_mode', 'shared');
  ensureSettingValue_(settings, 'require_roster', 'ya');
  ensureConfigColumns_(ss);

  var adminNote = getAdminPassword_()
    ? ''
    : ' Tetapkan ADMIN_PASSWORD dalam Project Settings > Script Properties untuk panel admin.';
  var message = 'Siap. Tab Settings, Roster, Attempts dan Submissions telah disediakan. '
    + 'Isi access_code dalam tab Settings atau guna panel admin (/#/admin), dan tambah senarai pelajar dalam tab Roster.'
    + adminNote;
  try {
    SpreadsheetApp.getUi().alert(message);
  } catch (e) {
    Logger.log(message);
  }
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
  var defaults = [['mode', 'practice'], ['total_min', DEFAULT_TOTAL_MIN]];
  defaults.forEach(function (pair) {
    if (headers.indexOf(pair[0]) === -1) {
      var col = sh.getLastColumn() + 1;
      sh.getRange(1, col).setValue(pair[0]).setFontWeight('bold');
      sh.getRange(2, col).setValue(pair[1]);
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
