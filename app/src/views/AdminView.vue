<script setup>
import { onMounted, ref } from 'vue';
import {
  AlertTriangle,
  RefreshCw,
  ArrowLeft,
  ShieldCheck
} from '@lucide/vue';
import AppLogo from '../components/AppLogo.vue';
import AppSpinner from '../components/AppSpinner.vue';
import AdminLogin from '../components/admin/AdminLogin.vue';
import AdminDashboard from '../components/admin/AdminDashboard.vue';
import { api } from '../lib/api';
import { toastInfo } from '../lib/toast';

const TOKEN_KEY = 'ujiandq_admin_token';

const phase = ref('checking'); // checking | login | dashboard | error
const token = ref('');
const bootstrap = ref(null);
const loginLoading = ref(false);
const loginError = ref('');
const bootError = ref('');

function setStoredToken(value) {
  token.value = value || '';
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function readStoredToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function isAuthError(error) {
  return error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET');
}

function setTitle() {
  document.title = 'Panel Pentadbir — Ujian DTP';
}

async function loadSession(candidateToken) {
  bootstrap.value = await api.adminBootstrap(candidateToken);
  phase.value = 'dashboard';
}

async function validateStoredSession() {
  const stored = readStoredToken();
  if (!stored) {
    phase.value = 'login';
    return;
  }
  token.value = stored;
  phase.value = 'checking';
  bootError.value = '';
  try {
    await loadSession(stored);
  } catch (error) {
    if (isAuthError(error)) {
      setStoredToken('');
      loginError.value = error.code === 'ADMIN_NOT_SET' ? error.message : 'Sesi admin telah tamat. Sila log masuk semula.';
      phase.value = 'login';
    } else {
      bootError.value = error instanceof Error ? error.message : 'Gagal menyemak sesi admin.';
      phase.value = 'error';
    }
  }
}

async function handleLogin(password) {
  if (loginLoading.value) return;
  loginLoading.value = true;
  loginError.value = '';
  try {
    const session = await api.adminLogin(password);
    setStoredToken(session.token);
    await loadSession(session.token);
  } catch (error) {
    loginError.value = error instanceof Error ? error.message : 'Log masuk gagal. Sila cuba lagi.';
    if (isAuthError(error)) setStoredToken('');
    phase.value = 'login';
  } finally {
    loginLoading.value = false;
  }
}

async function handleLogout() {
  const current = token.value;
  setStoredToken('');
  bootstrap.value = null;
  phase.value = 'login';
  loginError.value = '';
  if (current) {
    try {
      await api.adminLogout(current);
    } catch {
      /* ignore network errors on logout */
    }
  }
  toastInfo('Anda telah log keluar daripada panel pentadbir.', 3000);
}

function handleAuthError(error) {
  setStoredToken('');
  bootstrap.value = null;
  loginError.value =
    (error && error.message) || 'Sesi admin telah tamat atau tidak sah. Sila log masuk semula.';
  phase.value = 'login';
}

function handleTokenUpdated(newToken) {
  setStoredToken(newToken);
}

function retryBoot() {
  validateStoredSession();
}

function goLogin() {
  setStoredToken('');
  phase.value = 'login';
  loginError.value = '';
}

onMounted(() => {
  setTitle();
  validateStoredSession();
});
</script>

<template>
  <div v-if="phase === 'checking'" class="flex min-h-screen flex-col items-center justify-center bg-soft-pattern px-4">
    <AppLogo />
    <div class="mt-8 flex items-center gap-3 rounded-full border border-emerald-100 bg-white px-5 py-2.5 text-sm font-medium text-slate-500 shadow-sm">
      <AppSpinner size="h-4 w-4 text-emerald-700" />
      Menyemak sesi pentadbir...
    </div>
  </div>

  <div v-else-if="phase === 'error'" class="flex min-h-screen items-center justify-center bg-soft-pattern px-4 py-10">
    <div class="card w-full max-w-md p-6 text-center sm:p-8">
      <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
        <AlertTriangle class="h-5 w-5" />
      </span>
      <h1 class="mt-4 text-lg font-extrabold text-slate-900">Panel tidak dapat dimuatkan</h1>
      <p class="mt-2 text-sm leading-relaxed text-slate-500">{{ bootError }}</p>
      <div class="mt-6 space-y-2">
        <button type="button" class="btn-primary w-full" @click="retryBoot">
          <RefreshCw class="h-4 w-4" />
          Cuba Lagi
        </button>
        <button type="button" class="btn-secondary w-full" @click="goLogin">
          <ArrowLeft class="h-4 w-4" />
          Ke Log Masuk Admin
        </button>
      </div>
    </div>
  </div>

  <AdminLogin
    v-else-if="phase === 'login'"
    :loading="loginLoading"
    :error="loginError"
    @login="handleLogin"
  />

  <AdminDashboard
    v-else-if="phase === 'dashboard' && bootstrap"
    :token="token"
    :bootstrap="bootstrap"
    @auth-error="handleAuthError"
    @token-updated="handleTokenUpdated"
    @logout="handleLogout"
  />
</template>
