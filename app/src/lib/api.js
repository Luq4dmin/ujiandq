export const DEFAULT_BACKEND_URL =
  'https://script.google.com/macros/s/AKfycbzXc96WsW_6aQGMfTmCaiA8hxmpd4LaTMUg2yf8iRxto8rUfI2V7ZN61wdHG1S2hvpUAg/exec';

export const BACKEND_URL = String(import.meta.env.VITE_BACKEND_URL || DEFAULT_BACKEND_URL).trim();

export class ApiError extends Error {
  constructor(message, code = '', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 45000;

async function post(action, payload = {}, options = {}) {
  if (!BACKEND_URL) {
    throw new ApiError('URL backend belum ditetapkan.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeout || REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(BACKEND_URL, {
      method: 'POST',
      redirect: 'follow',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action }),
      signal: controller.signal
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new ApiError('Pelayan mengambil masa terlalu lama untuk menjawab. Sila cuba lagi.');
    }
    throw new ApiError('Tidak dapat menghubungi pelayan. Sila semak sambungan internet dan cuba lagi.');
  } finally {
    clearTimeout(timeout);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      `Respons pelayan tidak dapat dibaca${response.status ? ` (HTTP ${response.status})` : ''}. Sila cuba lagi.`,
      'BAD_RESPONSE',
      response.status
    );
  }

  if (!response.ok) {
    throw new ApiError(
      data && data.error ? data.error : `Pelayan mengembalikan ralat (HTTP ${response.status}).`,
      data && data.code ? data.code : '',
      response.status
    );
  }

  if (!data || typeof data !== 'object') {
    throw new ApiError('Respons pelayan tidak sah.', 'BAD_RESPONSE', response.status);
  }

  if (data.ok === false) {
    throw new ApiError(data.error || 'Permintaan tidak berjaya.', data.code || '', response.status);
  }

  return data;
}

export const api = {
  publicConfig: () => post('public_config'),
  startAttempt: ({ matric, code }) => post('start', { matric, code }, { timeout: 60000 }),
  submitAttempt: (payload) => post('submit', payload, { timeout: 60000 }),

  adminLogin: (password) => post('admin_login', { password }, { timeout: 60000 }),
  adminLogout: (token) => post('admin_logout', { token }),
  adminBootstrap: (token) => post('admin_bootstrap', { token }),
  adminSaveConfig: (token, config, sessionId = '') =>
    post('admin_save_config', sessionId ? { token, config, sessionId } : { token, config }),
  adminSaveSettings: (token, settings) => post('admin_save_settings', { token, settings }),
  adminSaveRoster: (token, roster) => post('admin_save_roster', { token, roster }),
  adminChangePassword: (token, currentPassword, newPassword) =>
    post('admin_change_password', { token, currentPassword, newPassword }),

  adminGetQuestions: (token, sessionId = '') =>
    post('admin_get_questions', sessionId ? { token, sessionId } : { token }),
  adminSaveQuestions: (token, questions, sessionId = '') =>
    post(
      'admin_save_questions',
      sessionId ? { token, questions, sessionId } : { token, questions },
      { timeout: 60000 }
    ),
  adminResults: (token, sessionId) => post('admin_results', { token, sessionId }),
  adminResultDetail: (token, row) => post('admin_result_detail', { token, row }),
  adminArchiveSession: (token, { newName = '', force = false, sessionId = '' } = {}) =>
    post('admin_archive_session', { token, newName, force, sessionId }, { timeout: 60000 }),

  // Multi-session management (each session = an independent exam paper).
  adminCreateSession: (token, { name = '', accessCode = '' } = {}) =>
    post('admin_create_session', { token, name, accessCode }, { timeout: 60000 }),
  // name: '' keeps the current name; accessCode: undefined leaves the code
  // untouched, '' clears it, otherwise a new unique code is set.
  adminSaveSession: (token, { sessionId, name = '', accessCode } = {}) => {
    const payload = { token, sessionId, name };
    if (accessCode !== undefined) payload.accessCode = accessCode;
    return post('admin_save_session', payload, { timeout: 60000 });
  }
};
