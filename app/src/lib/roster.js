let keySequence = 0;

export function newRowKey() {
  keySequence += 1;
  return `row-${Date.now().toString(36)}-${keySequence}`;
}

function cleanText(value) {
  return String(value == null ? '' : value).trim();
}

function parseActive(value) {
  const v = cleanText(value).toLowerCase();
  if (!v) return true;
  return !(v === 'tidak' || v === 'tidak aktif' || v === 'no' || v === 'false' || v === '0' || v === 'x');
}

/** Splits a delimited line, respecting double quotes for comma/semicolon input. */
function splitLine(line, delimiter) {
  if (delimiter === '\t') return line.split('\t');
  const out = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      out.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  out.push(current);
  return out;
}

function detectDelimiter(lines) {
  const sample = lines.slice(0, 20).join('\n');
  if (sample.includes('\t')) return '\t';
  if (sample.includes(';')) return ';';
  if (sample.includes(',')) return ',';
  return '\t';
}

const HEADER_ALIASES = {
  matric: ['matric', 'matrik', 'no_matrik', 'no_matric', 'no matrik', 'nomor matrik', 'nomatrik', 'id', 'id_pelajar', 'id pelajar'],
  name: ['name', 'nama', 'nama_pelajar', 'nama pelajar', 'student', 'pelajar'],
  className: ['classname', 'class_name', 'class', 'kelas', 'nama_kelas', 'nama kelas'],
  code: ['code', 'kod', 'kod_akses', 'kod akses', 'access_code', 'access code'],
  active: ['active', 'aktif', 'status', 'status_aktif', 'status aktif']
};

function normalizeHeader(cell) {
  return cleanText(cell).toLowerCase().replace(/[.\-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildHeaderMap(cells) {
  const map = {};
  cells.forEach((cell, index) => {
    const normalized = normalizeHeader(cell);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      const match = aliases.some((alias) => alias === normalized || alias.replace(/_/g, ' ') === normalized);
      if (match && map[field] === undefined) map[field] = index;
    }
  });
  return map;
}

function looksLikeHeader(cells) {
  const first = normalizeHeader(cells[0]);
  if (!first) return false;
  if (['matric', 'matrik', 'no matrik', 'no matric', 'nama', 'name'].includes(first)) return true;
  const map = buildHeaderMap(cells);
  return map.matric !== undefined && map.name !== undefined;
}

const POSITIONAL = { matric: 0, name: 1, className: 2, code: 3, active: 4 };

/**
 * Parses pasted roster text (TSV/CSV/semicolon or space-separated).
 * Columns (with or without a header row): matric, name, className, code, active.
 */
export function parseRosterText(text) {
  const rawLines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, ' ').trimEnd());
  const lines = rawLines.map((line) => line.trim()).filter(Boolean);

  const result = { rows: [], errors: [] };
  if (!lines.length) {
    result.errors.push({ line: 0, message: 'Tiada data untuk diimport.' });
    return result;
  }

  const delimiter = detectDelimiter(lines);
  let columns = POSITIONAL;
  let startIndex = 0;

  const firstCells = splitLine(lines[0], delimiter).map((cell) => cell.trim());

  if (looksLikeHeader(firstCells)) {
    const map = buildHeaderMap(firstCells);
    columns = {
      matric: map.matric ?? 0,
      name: map.name ?? 1,
      className: map.className,
      code: map.code,
      active: map.active
    };
    startIndex = 1;
  }

  const seen = new Map();
  for (let i = startIndex; i < lines.length; i += 1) {
    const originalLine = lines[i];
    const cells = splitLine(originalLine, delimiter).map((cell) => cell.trim());

    const matric = cleanText(cells[columns.matric]).toUpperCase();
    const name = cleanText(columns.name !== undefined ? cells[columns.name] : '');
    const className = cleanText(columns.className !== undefined ? cells[columns.className] : '');
    const code = cleanText(columns.code !== undefined ? cells[columns.code] : '');
    const active = columns.active !== undefined ? parseActive(cells[columns.active]) : true;

    if (!matric && !name && !className && !code) continue;

    const lineNo = i + 1;
    if (!matric) {
      result.errors.push({ line: lineNo, message: 'Nombor matrik tiada.' });
      continue;
    }
    if (!name) {
      result.errors.push({ line: lineNo, message: `Nama pelajar tiada untuk ${matric}.` });
      continue;
    }
    if (matric.length > 60) {
      result.errors.push({ line: lineNo, message: `Matrik terlalu panjang (${matric.slice(0, 20)}…).` });
      continue;
    }
    if (name.length > 150) {
      result.errors.push({ line: lineNo, message: `Nama terlalu panjang untuk ${matric}.` });
      continue;
    }
    if (className.length > 80) {
      result.errors.push({ line: lineNo, message: `Kelas terlalu panjang untuk ${matric}.` });
      continue;
    }
    if (code.length > 80) {
      result.errors.push({ line: lineNo, message: `Kod akses terlalu panjang untuk ${matric}.` });
      continue;
    }
    if (seen.has(matric)) {
      result.errors.push({
        line: lineNo,
        message: `Matrik berganda dalam import: ${matric} (baris ${seen.get(matric)}).`
      });
      continue;
    }
    seen.set(matric, lineNo);
    result.rows.push({ matric, name, className, code, active });
  }

  if (!result.rows.length && !result.errors.length) {
    result.errors.push({ line: 0, message: 'Tiada baris pelajar yang sah ditemui.' });
  }
  return result;
}

export function normalizeRow(row = {}) {
  return {
    matric: cleanText(row.matric).toUpperCase(),
    name: cleanText(row.name),
    className: cleanText(row.className),
    code: cleanText(row.code),
    active: row.active === true || row.active === 'ya' || row.active === 'yes' || row.active === 'true' || row.active === 1
  };
}

export function rowToApi(row) {
  const clean = normalizeRow(row);
  return { ...clean, active: clean.active ? 'ya' : 'tidak' };
}

export function rosterFromApi(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({
    ...normalizeRow(item),
    _key: newRowKey()
  }));
}

/** Stable representation used for dirty checking. */
export function rosterSignature(rows) {
  return JSON.stringify(
    (Array.isArray(rows) ? rows : []).map((row, index) => ({
      ...rowToApi(row),
      _order: index
    }))
  );
}

export function localRowSignature(row) {
  return JSON.stringify(rowToApi(row));
}

export function validateRosterRows(rows) {
  const errors = [];
  const seen = new Set();
  (Array.isArray(rows) ? rows : []).forEach((row, index) => {
    const clean = normalizeRow(row);
    const line = index + 1;
    if (!clean.matric) {
      errors.push(`Baris ${line}: nombor matrik diperlukan.`);
      return;
    }
    if (!clean.name) {
      errors.push(`Baris ${line} (${clean.matric}): nama pelajar diperlukan.`);
    }
    if (clean.matric.length > 60) errors.push(`Baris ${line}: matrik terlalu panjang.`);
    if (clean.name.length > 150) errors.push(`Baris ${line}: nama terlalu panjang.`);
    if (clean.className.length > 80) errors.push(`Baris ${line}: kelas terlalu panjang.`);
    if (clean.code.length > 80) errors.push(`Baris ${line}: kod akses terlalu panjang.`);
    if (seen.has(clean.matric)) {
      errors.push(`Matrik berganda: ${clean.matric}.`);
    }
    seen.add(clean.matric);
  });
  return errors;
}
