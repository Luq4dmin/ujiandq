/**
 * Harness: load apps-script/Code.gs into a Node vm sandbox so its pure
 * functions can be unit-tested against the REAL production code (no copy,
 * no modification). Apps Script platform services are stubbed to throw if
 * any code path tries to touch them — pure-logic tests never should.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE_PATH = path.join(__dirname, '..', '..', 'apps-script', 'Code.gs');

const APPS_SCRIPT_GLOBALS = [
  'SpreadsheetApp',
  'LockService',
  'PropertiesService',
  'UserProperties',
  'DocumentProperties',
  'ScriptProperties',
  'Utilities',
  'Session',
  'HtmlService',
  'UrlFetchApp',
  'ContentService',
  'CacheService',
  'Lock',
  'Logger',
  'ScriptApp'
];

function notStubbed(name) {
  return function () {
    throw new Error(
      'Apps Script service "' + name + '" was called during a pure-logic test. ' +
      'This function should not touch the spreadsheet/services.'
    );
  };
}

function makeStub(name) {
  // Most services are accessed as Namespace.method(); a callable Proxy with a
  // throwing function surface covers both shapes.
  const target = function () { return notStubbed(name)(); };
  return new Proxy(target, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive || prop === 'toString') return () => '[stub ' + name + ']';
      return makeStub(name + '.' + String(prop));
    },
    apply() { return notStubbed(name)(); }
  });
}

function loadCode() {
  const source = fs.readFileSync(CODE_PATH, 'utf8');
  const sandbox = { console };
  APPS_SCRIPT_GLOBALS.forEach(function (name) {
    sandbox[name] = makeStub(name);
  });
  const context = vm.createContext(sandbox);
  vm.runInContext(source, context, { filename: 'Code.gs' });
  // Helpers that create sandbox-realm values (e.g. Date must be an instance
  // of the sandbox's Date for `value instanceof Date` checks in Code.gs).
  vm.runInContext(
    'globalThis.__newDate = function (iso) { return new Date(iso); };',
    context
  );
  return context;
}

module.exports = { loadCode, CODE_PATH };
