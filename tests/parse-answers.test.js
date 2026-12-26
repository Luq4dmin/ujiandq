const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode } = require('./helpers/load-code.js');

const ctx = loadCode();
// Code.gs runs in a vm sandbox, so its returned objects have foreign-realm
// prototypes; normalise before deep comparisons.
const deepEq = (actual, expected, msg) => assert.deepStrictEqual(structuredClone(actual), expected, msg);

test('parseAnswers_: array form', function () {
  const out = ctx.parseAnswers_([
    { q: 0, selected: 2 },
    { q: 1, selected: null },
    { q: '3', selected: '1' },
    { q: 4, selected: '' },
    { q: 5, selected: undefined }
  ]);
  deepEq(out, { 0: 2, 1: null, 3: 1, 4: null, 5: null });
});

test('parseAnswers_: array form skips entries with invalid question index', function () {
  const out = ctx.parseAnswers_([
    { q: 'abc', selected: 1 },
    { q: NaN, selected: 1 },
    { selected: 2 },
    null,
    { q: 7, selected: 3 }
  ]);
  deepEq(out, { 7: 3 });
});

test('parseAnswers_: array form coerces string numbers', function () {
  const out = ctx.parseAnswers_([{ q: '0', selected: '3' }]);
  deepEq(out, { 0: 3 });
});

test('parseAnswers_: legacy comma-string form "q:selected"', function () {
  const out = ctx.parseAnswers_('0:2, 1:3, 2:0');
  deepEq(out, { 0: 2, 1: 3, 2: 0 });
});

test('parseAnswers_: legacy form tolerates whitespace', function () {
  const out = ctx.parseAnswers_('  0:1 ,\t1:2  ');
  deepEq(out, { 0: 1, 1: 2 });
});

test('parseAnswers_: legacy form maps empty/invalid/negative selections to null', function () {
  const out = ctx.parseAnswers_('0:,1:x,2:-1,3:abc');
  deepEq(out, { 0: null, 1: null, 2: null, 3: null });
});

test('parseAnswers_: legacy form skips malformed pairs', function () {
  const out = ctx.parseAnswers_('junk,,0:1,also junk');
  deepEq(out, { 0: 1 });
});

test('parseAnswers_: empty and null-ish inputs give empty map', function () {
  deepEq(ctx.parseAnswers_(''), {});
  deepEq(ctx.parseAnswers_(null), {});
  deepEq(ctx.parseAnswers_(undefined), {});
  deepEq(ctx.parseAnswers_('   '), {});
  deepEq(ctx.parseAnswers_([]), {});
});

test('parseAnswers_: later duplicate wins (last write)', function () {
  deepEq(ctx.parseAnswers_('0:1,0:2'), { 0: 2 });
  deepEq(ctx.parseAnswers_([{ q: 0, selected: 1 }, { q: 0, selected: 3 }]), { 0: 3 });
});
