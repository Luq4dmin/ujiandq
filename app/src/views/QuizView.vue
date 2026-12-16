<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  ArrowLeft,
  LoaderCircle
} from '@lucide/vue';
import AppLogo from '../components/AppLogo.vue';
import AppSpinner from '../components/AppSpinner.vue';
import QuizLogin from '../components/quiz/QuizLogin.vue';
import QuizRunner from '../components/quiz/QuizRunner.vue';
import QuizResult from '../components/quiz/QuizResult.vue';
import { api } from '../lib/api';
import { clearProgress, saveLastMatric, loadLastMatric } from '../lib/progress';
import { toastInfo } from '../lib/toast';

const stage = ref('loading'); // loading | load-error | login | quiz | submitting | submit-error | result
const info = ref(null);
const loadError = ref('');
const loginLoading = ref(false);
const loginError = ref('');
const lastMatric = ref(loadLastMatric());
const attempt = ref(null);
const result = ref(null);
const submitError = ref('');
const submitPayload = ref(null);
const autoSubmitted = ref(false);

function scrollTop() {
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
}

function setTitle(text) {
  if (typeof document !== 'undefined') document.title = text;
}

async function loadConfig() {
  stage.value = 'loading';
  loadError.value = '';
  try {
    const data = await api.publicConfig();
    if (!data.questionCount) {
      throw new Error('Tiada soalan sah ditemui. Sila hubungi pensyarah anda.');
    }
    info.value = data;
    const subject = `${data.config.kod || ''} ${data.config.subjek || ''}`.trim();
    setTitle(`Ujian DTP — ${subject}`);
    stage.value = 'login';
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : 'Gagal memuatkan tetapan ujian.';
    stage.value = 'load-error';
  }
}

async function handleLogin({ matric, code }) {
  if (loginLoading.value) return;
  loginError.value = '';
  loginLoading.value = true;
  try {
    const response = await api.startAttempt({ matric, code });
    saveLastMatric(matric);
    lastMatric.value = response.student?.matric || matric;
    attempt.value = response;
    result.value = null;
    submitError.value = '';
    submitPayload.value = null;
    autoSubmitted.value = false;
    stage.value = 'quiz';
    scrollTop();
    if (response.resumed) {
      toastInfo('Menyambung percubaan sedia ada anda.', 3200);
    }
  } catch (error) {
    loginError.value = error instanceof Error ? error.message : 'Log masuk gagal. Sila cuba lagi.';
  } finally {
    loginLoading.value = false;
  }
}

async function doSubmit(payload, auto = false) {
  stage.value = 'submitting';
  submitError.value = '';
  autoSubmitted.value = !!auto;
  scrollTop();
  try {
    const response = await api.submitAttempt(payload);
    result.value = response;
    if (attempt.value?.token) clearProgress(attempt.value.token);
    stage.value = 'result';
    const studentName = attempt.value?.student?.name || '';
    setTitle(`Keputusan Ujian — ${studentName}`);
    scrollTop();
    if (auto) {
      toastInfo('Masa keseluruhan tamat. Jawapan telah dihantar secara automatik.', 4200);
    }
  } catch (error) {
    submitError.value = error instanceof Error ? error.message : 'Penghantaran gagal. Sila cuba lagi.';
    stage.value = 'submit-error';
    scrollTop();
  }
}

function handleFinish({ answers, auto }) {
  if (!attempt.value) return;
  const cfg = attempt.value.config || {};
  const payload = {
    token: attempt.value.token,
    matric: attempt.value.student?.matric || attempt.value.matric,
    answers,
    kod: cfg.kod || '',
    subject: `${cfg.kod || ''} ${cfg.subjek || ''}`.trim(),
    semester: cfg.semester || ''
  };
  submitPayload.value = payload;
  doSubmit(payload, auto);
}

function retrySubmit() {
  if (!submitPayload.value) return;
  doSubmit(submitPayload.value, autoSubmitted.value);
}

function backToLogin() {
  const token = attempt.value?.token;
  // Keep the saved progress so the student can resume with the same attempt.
  if (token) {
    // Progress remains in localStorage keyed by token; nothing else to clean.
  }
  attempt.value = null;
  result.value = null;
  submitError.value = '';
  submitPayload.value = null;
  loginError.value = '';
  stage.value = 'login';
  scrollTop();
}

function restart() {
  attempt.value = null;
  result.value = null;
  submitPayload.value = null;
  submitError.value = '';
  loginError.value = '';
  stage.value = 'login';
  scrollTop();
  toastInfo('Terima kasih. Sesi ujian anda telah tamat.', 3200);
}

function beforeUnloadHandler(event) {
  if (stage.value === 'quiz' || stage.value === 'submitting') {
    event.preventDefault();
    event.returnValue = '';
  }
}

watch(stage, (value) => {
  if (value === 'result' || value === 'login') {
    // Titles are set by the relevant handlers.
  }
});

onMounted(() => {
  window.addEventListener('beforeunload', beforeUnloadHandler);
  loadConfig();
});

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', beforeUnloadHandler);
});
</script>

<template>
  <div v-if="stage === 'loading'" class="flex min-h-screen flex-col items-center justify-center bg-soft-pattern px-4">
    <AppLogo />
    <div class="mt-8 flex items-center gap-3 rounded-full border border-emerald-100 bg-white px-5 py-2.5 text-sm font-medium text-slate-500 shadow-sm">
      <AppSpinner size="h-4 w-4 text-emerald-700" />
      Menyediakan ujian...
    </div>
  </div>

  <div v-else-if="stage === 'load-error'" class="flex min-h-screen items-center justify-center bg-soft-pattern px-4 py-10">
    <div class="card w-full max-w-md p-6 text-center sm:p-8">
      <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
        <AlertTriangle class="h-5 w-5" />
      </span>
      <h1 class="mt-4 text-lg font-extrabold text-slate-900">Ujian tidak dapat dimuatkan</h1>
      <p class="mt-2 text-sm leading-relaxed text-slate-500">{{ loadError }}</p>
      <button type="button" class="btn-primary mt-6 w-full" @click="loadConfig">
        <RefreshCw class="h-4 w-4" />
        Cuba Lagi
      </button>
    </div>
  </div>

  <QuizLogin
    v-else-if="stage === 'login' && info"
    :info="info"
    :loading="loginLoading"
    :error="loginError"
    :initial-matric="lastMatric"
    @submit="handleLogin"
  />

  <QuizRunner
    v-else-if="stage === 'quiz' && attempt"
    :attempt="attempt"
    @finish="handleFinish"
  />

  <div v-else-if="stage === 'submitting'" class="flex min-h-screen items-center justify-center bg-soft-pattern px-4">
    <div class="card w-full max-w-md p-7 text-center sm:p-8">
      <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
        <LoaderCircle class="h-6 w-6 animate-spin" />
      </div>
      <h1 class="mt-4 text-lg font-extrabold text-slate-900">Menghantar jawapan...</h1>
      <p class="mt-2 text-sm leading-relaxed text-slate-500">
        Markah anda sedang dikira dan disahkan oleh pelayan. Sila jangan tutup halaman ini.
      </p>
      <div class="mt-5 flex items-center justify-center gap-2 rounded-xl bg-emerald-50/70 px-4 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-100">
        <ShieldCheck class="h-4 w-4" />
        Pengesahan pihak pelayan
      </div>
      <p v-if="autoSubmitted" class="mt-3 text-xs text-slate-400">Dihantar secara automatik kerana masa telah tamat.</p>
    </div>
  </div>

  <div v-else-if="stage === 'submit-error'" class="flex min-h-screen items-center justify-center bg-soft-pattern px-4 py-10">
    <div class="card w-full max-w-md p-6 sm:p-8">
      <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
        <AlertTriangle class="h-5 w-5" />
      </span>
      <h1 class="mt-4 text-lg font-extrabold text-slate-900">Penghantaran tidak berjaya</h1>
      <p class="mt-2 text-sm leading-relaxed text-slate-500">{{ submitError }}</p>
      <div class="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
        Jawapan anda masih disimpan pada peranti ini. Sila tekan <strong class="font-bold">Cuba Hantar Semula</strong> untuk
        menghantar semula. Jika masalah berterusan, hubungi pensyarah anda.
      </div>
      <div class="mt-5 space-y-2">
        <button type="button" class="btn-primary w-full" @click="retrySubmit">
          <RefreshCw class="h-4 w-4" />
          Cuba Hantar Semula
        </button>
        <button type="button" class="btn-secondary w-full" @click="backToLogin">
          <ArrowLeft class="h-4 w-4" />
          Kembali ke Log Masuk
        </button>
      </div>
    </div>
  </div>

  <QuizResult
    v-else-if="stage === 'result' && result && attempt"
    :result="result"
    :attempt="attempt"
    @restart="restart"
  />
</template>
