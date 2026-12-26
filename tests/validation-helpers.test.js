const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode } = require('./helpers/load-code.js');

const ctx = loadCode();
// Code.gs runs in a vm sandbox, so its returned objects have foreign-realm
// prototypes; normalise before deep comparisons.
const deepEq = (actual, expected, msg) => assert.deepStrictEqual(structuredClone(actual), expected, msg);

test('str_: trims and stringifies, null-ish becomes empty string', function () {
  assert.equal(ctx.str_('  hi  '), 'hi');
  assert.equal(ctx.str_(null), '');
  assert.equal(ctx.str_(undefined), '');
  assert.equal(ctx.str_(42), '42');
});

test('numOrNull_: empty-ish -> null, numeric strings parse, garbage -> null', function () {
  assert.equal(ctx.numOrNull_(''), null);
  assert.equal(ctx.numOrNull_(null), null);
  assert.equal(ctx.numOrNull_(undefined), null);
  assert.equal(ctx.numOrNull_('12.5'), 12.5);
  assert.equal(ctx.numOrNull_(7), 7);
  assert.equal(ctx.numOrNull_('abc'), null);
});

test('isoText_: Date -> ISO string, other values -> trimmed string', function () {
  // must be a sandbox-realm Date so `instanceof Date` inside Code.gs matches
  const d = ctx.__newDate('2026-01-02T03:04:05.000Z');
  assert.equal(ctx.isoText_(d), '2026-01-02T03:04:05.000Z');
  assert.equal(ctx.isoText_('  x  '), 'x');
  assert.equal(ctx.isoText_(null), '');
});

test('isActive_: blank/ya/yes/true/1 active, everything else inactive', function () {
  for (const v of ['', 'ya', 'YA', 'yes', 'true', '1', '  Ya  ']) {
    assert.equal(ctx.isActive_(v), true, 'expected active for ' + JSON.stringify(v));
  }
  for (const v of ['tidak', 'no', 'false', '0', 'x']) {
    assert.equal(ctx.isActive_(v), false, 'expected inactive for ' + JSON.stringify(v));
  }
});

test('isTrue_: honours default for blank values', function () {
  assert.equal(ctx.isTrue_('', true), true);
  assert.equal(ctx.isTrue_('', false), false);
  assert.equal(ctx.isTrue_(null, true), true);
  assert.equal(ctx.isTrue_('ya', false), true);
  assert.equal(ctx.isTrue_('tidak', true), false);
});

test('safeCell_: prefixes formula-injection characters', function () {
  assert.equal(ctx.safeCell_('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(ctx.safeCell_('+cmd'), "'+cmd");
  assert.equal(ctx.safeCell_('-1'), "'-1");
  assert.equal(ctx.safeCell_('@x'), "'@x");
  assert.equal(ctx.safeCell_('\tcmd'), "'\tcmd");
});

test('safeCell_: leaves numbers, booleans and normal strings untouched', function () {
  assert.equal(ctx.safeCell_(42), 42);
  assert.equal(ctx.safeCell_(true), true);
  assert.equal(ctx.safeCell_('Ahmad'), 'Ahmad');
  assert.equal(ctx.safeCell_(null), '');
});

test('timingSafeEqual_: equality regardless of content position', function () {
  assert.equal(ctx.timingSafeEqual_('abc', 'abc'), true);
  assert.equal(ctx.timingSafeEqual_('abc', 'abd'), false);
  assert.equal(ctx.timingSafeEqual_('abc', 'ab'), false);
  assert.equal(ctx.timingSafeEqual_('', ''), true);
  assert.equal(ctx.timingSafeEqual_(null, ''), true);
});

test('ok_/err_: response envelope shapes', function () {
  const ok = ctx.ok_({ a: 1, b: 2 });
  assert.equal(ok.ok, true);
  assert.equal(ok.a, 1);
  assert.equal(ok.b, 2);
  assert.equal(ctx.ok_().ok, true);

  const err = ctx.err_('rosak', 'BAD');
  assert.equal(err.ok, false);
  assert.equal(err.error, 'rosak');
  assert.equal(err.code, 'BAD');
  assert.equal('code' in ctx.err_('rosak'), false);
});

test('resolveArahan_: explicit arahan (even empty) wins, otherwise default', function () {
  assert.equal(ctx.resolveArahan_({ arahan: '自定义' }), '自定义');
  assert.equal(ctx.resolveArahan_({ arahan: '' }), '');
  const fallback = ctx.resolveArahan_({});
  assert.equal(ctx.resolveArahan_(null), fallback);
  // top-level `const` values (DEFAULT_ARAHAN) are not exposed on the vm
  // context, so verify the default's shape instead of its identity
  assert.match(fallback, /^Log masuk menggunakan nombor matrik/);
  assert.match(fallback, /\{maxTime\} saat/);
  assert.match(fallback, /\{totalMin\} minit/);
});

test('attemptIsUsed_: defaults to false, uses isTrue_ semantics', function () {
  assert.equal(ctx.attemptIsUsed_('ya'), true);
  assert.equal(ctx.attemptIsUsed_(''), false);
  assert.equal(ctx.attemptIsUsed_(null), false);
  assert.equal(ctx.attemptIsUsed_(true), true);
});

test('pruneSessions_: drops expired, caps to ADMIN_MAX_SESSIONS keeping latest exp', function () {
  const now = 1000;
  const sessions = {};
  // 25 valid sessions + 2 expired
  for (let i = 0; i < 25; i++) {
    sessions['t' + i] = { exp: now + 1000 + i, created: now };
  }
  sessions['dead1'] = { exp: now - 1, created: now };
  sessions['dead2'] = { exp: now, created: now }; // exp must be strictly > now

  const out = ctx.pruneSessions_(sessions, now);
  const keys = Object.keys(out);
  assert.equal(keys.length, 20);
  // expired gone
  assert.equal('dead1' in out, false);
  assert.equal('dead2' in out, false);
  // the 20 with the LATEST exp survive (t5..t24)
  for (let i = 5; i <= 24; i++) assert.equal('t' + i in out, true, 't' + i + ' should survive');
  for (let i = 0; i < 5; i++) assert.equal('t' + i in out, false, 't' + i + ' should be pruned');
});

test('pruneSessions_: null-ish input gives empty object', function () {
  deepEq(ctx.pruneSessions_(null, 0), {});
});

test('nextSessionIdentity_: first session and increments', function () {
  deepEq(ctx.nextSessionIdentity_([]), { id: 'sesi-1', number: 1 });
  deepEq(ctx.nextSessionIdentity_(['sesi-1']), { id: 'sesi-2', number: 2 });
  deepEq(ctx.nextSessionIdentity_(['sesi-1', 'sesi-2', 'sesi-3']), { id: 'sesi-4', number: 4 });
});

test('nextSessionIdentity_: ignores non-conforming ids and fills gaps', function () {
  deepEq(ctx.nextSessionIdentity_(['legacy', 'SESİ-X']), { id: 'sesi-1', number: 1 });
  deepEq(ctx.nextSessionIdentity_(['sesi-2']), { id: 'sesi-3', number: 3 });
  deepEq(ctx.nextSessionIdentity_(['sesi-7', 'sesi-3']), { id: 'sesi-8', number: 8 });
});
