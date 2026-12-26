/**
 * In-memory mock of the Apps Script spreadsheet services, so `submitAttempt_`
 * (and future functions that touch sheets) can be tested against the REAL
 * Code.gs without Google. The mock mirrors the subset of the Sheet API that
 * Code.gs actually uses: getRange/getValue(s)/setValue(s)/appendRow,
 * getDataRange, getLastRow, getLastColumn, getSheetByName, insertSheet.
 */
const vm = require('node:vm');
const { loadCode } = require('./load-code');

function isBlank(v) {
  return v === undefined || v === null || v === '';
}

function createSheetMock(name, rows) {
  const data = rows.map(function (r) { return r.slice(); });

  function lastRowOf() {
    let last = 0;
    data.forEach(function (r, i) {
      if (r.some(function (c) { return !isBlank(c); })) last = i + 1;
    });
    return last;
  }

  function lastColOf() {
    let last = 0;
    data.forEach(function (r) {
      for (let i = r.length; i > 0; i--) {
        if (!isBlank(r[i - 1])) { last = Math.max(last, i); break; }
      }
    });
    return last;
  }

  function write(row, col, value) {
    while (data.length < row) data.push([]);
    const target = data[row - 1];
    while (target.length < col) target.push('');
    target[col - 1] = value;
  }

  function getRange(row, col, numRows, numCols) {
    numRows = numRows == null ? 1 : numRows;
    numCols = numCols == null ? 1 : numCols;
    if (row < 1 || col < 1 || numRows < 0 || numCols < 0) {
      throw new Error('Invalid range: ' + [row, col, numRows, numCols].join(','));
    }
    return {
      getValues: function () {
        const out = [];
        for (let r = row; r < row + numRows; r++) {
          const src = data[r - 1] || [];
          const outRow = [];
          for (let c = col; c < col + numCols; c++) {
            outRow.push(src[c - 1] === undefined ? '' : src[c - 1]);
          }
          out.push(outRow);
        }
        return out;
      },
      getValue: function () { return this.getValues()[0][0]; },
      setValues: function (matrix) {
        matrix.forEach(function (r, ri) {
          r.forEach(function (v, ci) { write(row + ri, col + ci, v); });
        });
        return this;
      },
      setValue: function (v) { write(row, col, v); return this; },
      clearContent: function () {
        for (let r = row; r < row + numRows; r++) {
          for (let c = col; c < col + numCols; c++) write(r, c, '');
        }
        return this;
      },
      setFontWeight: function () { return this; }
    };
  }

  const sheet = {
    getName: function () { return name; },
    getLastRow: lastRowOf,
    getLastColumn: lastColOf,
    getDataRange: function () {
      return getRange(1, 1, Math.max(lastRowOf(), 1), Math.max(lastColOf(), 1));
    },
    getRange: getRange,
    appendRow: function (values) {
      data.push(values.slice());
      return sheet;
    },
    setFrozenRows: function () {},
    insertRow: function () {},
    deleteRow: function () {}
  };
  return sheet;
}

function createSpreadsheetMock(sheetsByName) {
  const sheets = {};
  Object.keys(sheetsByName).forEach(function (name) {
    sheets[name] = createSheetMock(name, sheetsByName[name]);
  });
  return {
    getSheetByName: function (name) { return sheets[name] || null; },
    insertSheet: function (name) {
      const s = createSheetMock(name, []);
      sheets[name] = s;
      return s;
    },
    getSheets: function () { return Object.keys(sheets).map(function (n) { return sheets[n]; }); },
    getId: function () { return 'mock-spreadsheet-id'; },
    getUrl: function () { return 'https://example.invalid/spreadsheet'; }
  };
}

/**
 * Replace the throwing SpreadsheetApp/LockService/PropertiesService stubs with
 * the in-memory mock, and install a controllable clock:
 *   ctx.__setNow(ms)  — pins Date.now()/new Date() to a fixed instant.
 * Returns { ctx, ss, lock } where lock = { waits, releases } call counters.
 */
function loadCodeWithSheets(sheetsByName) {
  const ctx = loadCode();
  const ss = createSpreadsheetMock(sheetsByName);
  const lock = { waits: 0, releases: 0 };

  vm.runInContext(
    'var __RealDate = Date;' +
    'var __nowBase = null;' +
    'globalThis.__setNow = function (ms) { __nowBase = ms; };' +
    'globalThis.Date = new Proxy(__RealDate, {' +
    '  construct: function (t, args) {' +
    '    if (!args.length) return new t(__nowBase == null ? Date.now() : __nowBase);' +
    '    return new (Function.prototype.bind.apply(t, [null].concat(Array.prototype.slice.call(args))))();' +
    '  },' +
    '  apply: function (t, thisArg, args) { return Reflect.apply(t, thisArg, args); },' +
    '  get: function (t, prop) {' +
    "    if (prop === 'now') return function () { return __nowBase == null ? Date.now() : __nowBase; };" +
    '    var v = Reflect.get(t, prop);' +
    '    return typeof v === "function" ? v.bind(t) : v;' +
    '  }' +
    '});',
    ctx
  );

  ctx.SpreadsheetApp = {
    openById: function () { return ss; },
    getActiveSpreadsheet: function () { return ss; },
    getSpreadsheet: function () { return ss; }
  };
  ctx.PropertiesService = {
    getScriptProperties: function () {
      return { getProperty: function () { return null; }, setProperty: function () {}, getProperties: function () { return {}; } };
    }
  };
  ctx.LockService = {
    getScriptLock: function () {
      return {
        waitLock: function () { lock.waits += 1; },
        releaseLock: function () { lock.releases += 1; },
        tryLock: function () { lock.waits += 1; return true; }
      };
    }
  };
  ctx.Logger = { log: function () {} };

  return { ctx: ctx, ss: ss, lock: lock };
}

module.exports = { loadCodeWithSheets, createSheetMock, createSpreadsheetMock };
