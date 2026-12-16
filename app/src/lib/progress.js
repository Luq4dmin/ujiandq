const PROGRESS_PREFIX = 'ujiandq_progress_';
const LAST_MATRIC_KEY = 'ujiandq_last_matric';

export function loadProgress(token) {
  if (!token) return null;
  try {
    const raw = localStorage.getItem(PROGRESS_PREFIX + token);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveProgress(token, state) {
  if (!token) return;
  try {
    localStorage.setItem(PROGRESS_PREFIX + token, JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch {
    /* storan tidak tersedia */
  }
}

export function clearProgress(token) {
  if (!token) return;
  try {
    localStorage.removeItem(PROGRESS_PREFIX + token);
  } catch {
    /* storan tidak tersedia */
  }
}

export function loadLastMatric() {
  try {
    return localStorage.getItem(LAST_MATRIC_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLastMatric(matric) {
  try {
    if (matric) localStorage.setItem(LAST_MATRIC_KEY, String(matric));
  } catch {
    /* storan tidak tersedia */
  }
}
