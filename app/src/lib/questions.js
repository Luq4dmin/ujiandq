let keySequence = 0;

export function newQuestionKey() {
  keySequence += 1;
  return `q-${Date.now().toString(36)}-${keySequence}`;
}

export const MAX_QUESTIONS = 500;
export const MAX_QUESTION_LENGTH = 2000;
export const MAX_OPTION_LENGTH = 500;
export const MAX_EXPLANATION_LENGTH = 2000;

function cleanText(value) {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
}

export function normalizeQuestion(row = {}) {
  const rawOptions = Array.isArray(row.options)
    ? row.options
    : [row.pilihan_1, row.pilihan_2, row.pilihan_3, row.pilihan_4];
  const rawCorrect = row.correct !== undefined && row.correct !== null && row.correct !== '' ? Number(row.correct) : -1;
  const correct = Number.isInteger(rawCorrect) && rawCorrect >= 0 && rawCorrect <= 3 ? rawCorrect : -1;
  return {
    q: cleanText(row.q !== undefined ? row.q : row.soalan),
    options: [0, 1, 2, 3].map((index) => cleanText(rawOptions[index])),
    correct,
    explanation: cleanText(row.explanation !== undefined ? row.explanation : row.keterangan)
  };
}

export function questionFromImport(row) {
  return {
    ...normalizeQuestion(row),
    _key: newQuestionKey()
  };
}

export function questionsFromApi(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({
    ...normalizeQuestion(item),
    _key: newQuestionKey()
  }));
}

export function questionToApi(row) {
  const clean = normalizeQuestion(row);
  return {
    q: clean.q,
    options: clean.options,
    correct: clean.correct,
    explanation: clean.explanation
  };
}

export function questionsSignature(rows) {
  return JSON.stringify(
    (Array.isArray(rows) ? rows : []).map((row, index) => ({
      ...questionToApi(row),
      _order: index
    }))
  );
}

export function validateQuestions(rows) {
  const errors = [];
  const list = Array.isArray(rows) ? rows : [];
  if (list.length > MAX_QUESTIONS) {
    errors.push(`Bilangan soalan melebihi had ${MAX_QUESTIONS}.`);
    return errors;
  }
  list.forEach((row, index) => {
    const clean = normalizeQuestion(row);
    const no = index + 1;
    if (!clean.q) {
      errors.push(`Soalan ${no}: teks soalan diperlukan.`);
    } else if (clean.q.length > MAX_QUESTION_LENGTH) {
      errors.push(`Soalan ${no}: teks soalan terlalu panjang.`);
    }
    for (let i = 0; i < 4; i += 1) {
      if (!clean.options[i]) {
        errors.push(`Soalan ${no}: pilihan ${i + 1} diperlukan.`);
      } else if (clean.options[i].length > MAX_OPTION_LENGTH) {
        errors.push(`Soalan ${no}: pilihan ${i + 1} terlalu panjang.`);
      }
    }
    if (clean.correct < 0) {
      errors.push(`Soalan ${no}: pilih jawapan betul (1 hingga 4).`);
    }
    if (clean.explanation.length > MAX_EXPLANATION_LENGTH) {
      errors.push(`Soalan ${no}: keterangan terlalu panjang.`);
    }
  });
  return errors;
}

/* --------------------------- Bulk import parser --------------------------- */

const HEADER_ALIASES = {
  q: ['soalan', 'question', 'q', 'teks soalan', 'soalan arab', 'teks'],
  opt1: [
    'pilihan 1', 'pilihan1', 'option 1', 'option1', 'pilihan a', 'pilihan_a',
    'a', 'opt1', 'opt 1', 'opt_1', 'choice 1', 'choice1', 'choice a'
  ],
  opt2: [
    'pilihan 2', 'pilihan2', 'option 2', 'option2', 'pilihan b', 'pilihan_b',
    'b', 'opt2', 'opt 2', 'opt_2', 'choice 2', 'choice2', 'choice b'
  ],
  opt3: [
    'pilihan 3', 'pilihan3', 'option 3', 'option3', 'pilihan c', 'pilihan_c',
    'c', 'opt3', 'opt 3', 'opt_3', 'choice 3', 'choice3', 'choice c'
  ],
  opt4: [
    'pilihan 4', 'pilihan4', 'option 4', 'option4', 'pilihan d', 'pilihan_d',
    'd', 'opt4', 'opt 4', 'opt_4', 'choice 4', 'choice4', 'choice d'
  ],
  correct: [
    'jawapan', 'jawaban', 'jawapan betul', 'jawapan_betul', 'kunci', 'correct',
    'answer', 'correct answer', 'correct_answer', 'jawapan 1 4'
  ],
  explanation: ['keterangan', 'penjelasan', 'huraian', 'explanation', 'nota', 'note', 'catatan']
};

const POSITIONAL = { q: 0, opt1: 1, opt2: 2, opt3: 3, opt4: 4, correct: 5, explanation: 6 };

function normalizeHeader(cell) {
  return cleanText(cell)
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[.\-_]+/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildHeaderMap(cells) {
  const map = {};
  cells.forEach((cell, index) => {
    const normalized = normalizeHeader(cell);
    if (!normalized) return;
    Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
      if (map[field] !== undefined) return;
      const match = aliases.some((alias) => normalizeHeader(alias) === normalized);
      if (match) map[field] = index;
    });
  });
  return map;
}

function looksLikeHeader(cells) {
  const map = buildHeaderMap(cells);
  // A complete header maps both the question and answer columns.
  if (map.q !== undefined && map.correct !== undefined) return true;
  const first = normalizeHeader(cells[0]);
  const isQuestionTitle = HEADER_ALIASES.q.some((alias) => normalizeHeader(alias) === first);
  if (!isQuestionTitle) return false;
  // Recognise a partial header (e.g. missing the Jawapan column) only when
  // another cell is a multi-character title. This prevents real data rows
  // whose option cells are single letters like "a,b,c,d" from being misread
  // as headers.
  return cells.slice(1).some((cell) => {
    const normalized = normalizeHeader(cell);
    if (normalized.length <= 1) return false;
    return Object.values(HEADER_ALIASES).some((aliases) =>
      aliases.some((alias) => normalizeHeader(alias) === normalized)
    );
  });
}

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 20).join('\n');
  if (sample.includes('\t')) return '\t';
  if (sample.includes(';')) return ';';
  if (sample.includes(',')) return ',';
  return '\t';
}

/** Parses delimited text into rows, respecting quoted cells (including newlines). */
function parseDelimitedRows(text, delimiter) {
  const rows = [];
  let cells = [];
  let current = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const pushCell = () => {
    cells.push(current);
    current = '';
  };
  const pushRow = () => {
    pushCell();
    rows.push({ cells, line: rowLine });
    cells = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        if (char === '\n') line += 1;
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      pushCell();
    } else if (char === '\n') {
      pushRow();
      line += 1;
      rowLine = line;
    } else if (char !== '\r') {
      current += char;
    }
  }
  if (current !== '' || cells.length) pushRow();
  return rows;
}

/**
 * Parses pasted question text (TSV/CSV/semicolon).
 * Columns: soalan, pilihan_1..pilihan_4, jawapan (1-4), keterangan (optional).
 * A header row is detected and mapped automatically when present.
 */
export function parseQuestionsText(text) {
  const result = { rows: [], errors: [], totalRows: 0 };
  const source = String(text || '');
  if (!source.trim()) {
    result.errors.push({ line: 0, message: 'Tiada data untuk diimport.' });
    return result;
  }

  const delimiter = detectDelimiter(source);
  const parsed = parseDelimitedRows(source, delimiter)
    .map((row) => ({ line: row.line, cells: row.cells.map((cell) => cleanText(cell)) }))
    .filter((row) => row.cells.some((cell) => cell !== ''));

  if (!parsed.length) {
    result.errors.push({ line: 0, message: 'Tiada data untuk diimport.' });
    return result;
  }

  let columns = POSITIONAL;
  let startIndex = 0;
  let hasHeader = false;

  if (looksLikeHeader(parsed[0].cells)) {
    hasHeader = true;
    const map = buildHeaderMap(parsed[0].cells);
    columns = map;
    startIndex = 1;
    const missing = [];
    if (columns.q === undefined) missing.push('Soalan');
    if (columns.opt1 === undefined) missing.push('Pilihan 1');
    if (columns.opt2 === undefined) missing.push('Pilihan 2');
    if (columns.opt3 === undefined) missing.push('Pilihan 3');
    if (columns.opt4 === undefined) missing.push('Pilihan 4');
    if (columns.correct === undefined) missing.push('Jawapan');
    if (missing.length) {
      result.errors.push({
        line: parsed[0].line,
        message: `Tajuk lajur tidak lengkap: ${missing.join(', ')}.`
      });
      return result;
    }
  }

  result.hasHeader = hasHeader;

  for (let i = startIndex; i < parsed.length; i += 1) {
    const row = parsed[i];
    const cells = row.cells;
    result.totalRows += 1;
    const cell = (index) => (index === undefined ? '' : cleanText(cells[index]));

    const q = cell(columns.q);
    const options = [cell(columns.opt1), cell(columns.opt2), cell(columns.opt3), cell(columns.opt4)];
    const answerRaw = cell(columns.correct);
    const explanation = cell(columns.explanation);

    if (!q) {
      result.errors.push({ line: row.line, message: 'Teks soalan tiada.' });
      continue;
    }
    if (q.length > MAX_QUESTION_LENGTH) {
      result.errors.push({ line: row.line, message: `Teks soalan terlalu panjang (${q.slice(0, 24)}…).` });
      continue;
    }
    let optionError = '';
    for (let oi = 0; oi < 4; oi += 1) {
      if (!options[oi]) {
        optionError = `Pilihan ${oi + 1} tiada.`;
        break;
      }
      if (options[oi].length > MAX_OPTION_LENGTH) {
        optionError = `Pilihan ${oi + 1} terlalu panjang.`;
        break;
      }
    }
    if (optionError) {
      result.errors.push({ line: row.line, message: optionError });
      continue;
    }
    if (!/^[1-4]$/.test(answerRaw)) {
      result.errors.push({
        line: row.line,
        message: answerRaw ? `Jawapan "${answerRaw}" tidak sah (mesti 1 hingga 4).` : 'Jawapan betul tiada (mesti 1 hingga 4).'
      });
      continue;
    }
    if (explanation.length > MAX_EXPLANATION_LENGTH) {
      result.errors.push({ line: row.line, message: 'Keterangan terlalu panjang.' });
      continue;
    }
    result.rows.push({
      q,
      options,
      correct: Number(answerRaw) - 1,
      explanation
    });
  }

  if (!result.rows.length && !result.errors.length) {
    result.errors.push({ line: 0, message: 'Tiada baris soalan yang sah ditemui.' });
  }
  return result;
}
