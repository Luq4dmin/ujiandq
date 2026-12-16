export const DETAIL_LETTERS_LATIN = ['A', 'B', 'C', 'D'];
export const DETAIL_LETTERS_ARABIC = ['أ', 'ب', 'ج', 'د'];

function toIndex(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

/** Normalises a stored detail record so old and new submissions render alike. */
export function normalizeDetail(item, index = 0) {
  const raw = item && typeof item === 'object' ? item : {};
  const question = String(raw.question || raw.qText || raw.soalan || '').trim();
  const options = Array.isArray(raw.options)
    ? raw.options.map((option) => String(option == null ? '' : option).trim())
    : [];
  const selected = toIndex(raw.selected);
  const correct = toIndex(raw.correct);
  const isCorrect =
    typeof raw.isCorrect === 'boolean'
      ? raw.isCorrect
      : selected !== null && correct !== null && selected === correct;
  const qRaw = toIndex(raw.q);
  return {
    q: qRaw === null ? index : qRaw,
    question,
    options,
    selected,
    correct,
    isCorrect,
    explanation: String(raw.explanation == null ? '' : raw.explanation).trim()
  };
}

export function normalizeDetails(details) {
  return (Array.isArray(details) ? details : []).map((item, index) => normalizeDetail(item, index));
}

export function detailOptionText(detail, index, letters = DETAIL_LETTERS_LATIN) {
  if (index === null || index === undefined || index < 0) return '-';
  if (detail && detail.options && detail.options[index] !== undefined && detail.options[index] !== '') {
    return detail.options[index];
  }
  return `Pilihan ${letters[index] || index + 1}`;
}
