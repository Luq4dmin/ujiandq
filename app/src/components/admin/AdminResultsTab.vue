<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import {
  Search,
  RefreshCw,
  FileDown,
  AlertTriangle,
  Info,
  Users,
  Trophy,
  Target,
  ChartColumnBig,
  Eye,
  X,
  Layers
} from '@lucide/vue';
import AppModal from '../AppModal.vue';
import AppSpinner from '../AppSpinner.vue';
import { api } from '../../lib/api';
import {
  DETAIL_LETTERS_LATIN,
  detailOptionText,
  normalizeDetails
} from '../../lib/results';
import { formatDateTime, formatScore, pad2, sanitizeFilenamePart } from '../../lib/format';
import { toastError, toastInfo, toastSuccess } from '../../lib/toast';

const props = defineProps({
  token: { type: String, required: true },
  sessions: { type: Array, default: () => [] },
  activeSessionId: { type: String, default: '' }
});
const emit = defineEmits(['auth-error']);

const sessions = ref(Array.isArray(props.sessions) ? props.sessions.slice() : []);
const activeSessionId = ref(props.activeSessionId || '');
const selectedSession = ref(props.activeSessionId || '');
const submissions = ref([]);
const loading = ref(false);
const hasLoaded = ref(false);
const loadError = ref('');

const search = ref('');
const classFilter = ref('all');
const sortBy = ref('newest');

const detailOpen = ref(false);
const detailLoading = ref(false);
const detailError = ref('');
const detailData = ref(null);
const detailCache = ref({});

const pdfBusyRow = ref(null);
const zipBusy = ref(false);
const zipProgress = ref({ current: 0, total: 0 });
const zipFailures = ref([]);

function isAuthError(error) {
  return !!error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET');
}

function sessionNameFor(id) {
  if (!id) return '';
  const found = sessions.value.find((item) => item && item.id === id);
  return found ? found.name : '';
}

const sessionLabel = computed(() => {
  if (selectedSession.value === 'all') return 'Semua Sesi';
  return sessionNameFor(selectedSession.value) || sessionNameFor(activeSessionId.value) || 'Sesi semasa';
});

/* -------------------------------- Loading --------------------------------- */
async function loadResults(sessionId) {
  if (zipBusy.value) return;
  loading.value = true;
  loadError.value = '';
  try {
    const target = sessionId || selectedSession.value || activeSessionId.value || undefined;
    const response = await api.adminResults(props.token, target);
    if (Array.isArray(response.sessions) && response.sessions.length) {
      sessions.value = response.sessions;
    }
    activeSessionId.value = response.activeSessionId || activeSessionId.value;
    selectedSession.value = response.sessionId || target || activeSessionId.value;
    submissions.value = Array.isArray(response.submissions) ? response.submissions : [];
    detailCache.value = {};
    detailOpen.value = false;
    detailData.value = null;
    detailError.value = '';
    classFilter.value = 'all';
    hasLoaded.value = true;
  } catch (error) {
    if (isAuthError(error)) {
      emit('auth-error', error);
      return;
    }
    loadError.value = (error && error.message) || 'Gagal memuatkan keputusan.';
  } finally {
    loading.value = false;
  }
}

function onSessionChange() {
  loadResults(selectedSession.value);
}

watch(
  () => props.sessions,
  (value) => {
    if (Array.isArray(value) && value.length) sessions.value = value.slice();
  }
);

/* --------------------------------- Stats ---------------------------------- */
function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function numericValues(list, key) {
  return list
    .map((item) => item[key])
    .filter((value) => value !== null && value !== undefined && value !== '' && !Number.isNaN(Number(value)))
    .map((value) => Number(value));
}

const stats = computed(() => {
  const list = submissions.value;
  const scores = numericValues(list, 'score');
  const percentages = numericValues(list, 'percentage');
  const avgScore = average(scores);
  const avgPercentage = average(percentages);
  return {
    respondents: list.length,
    avgScore,
    avgPercentage,
    highest: scores.length ? Math.max(...scores) : null,
    lowest: scores.length ? Math.min(...scores) : null,
    highestPct: percentages.length ? Math.max(...percentages) : null,
    lowestPct: percentages.length ? Math.min(...percentages) : null
  };
});

function formatAvg(value) {
  if (value === null || value === undefined) return '—';
  return formatScore(Math.round(value * 10) / 10);
}

function formatPct(value) {
  if (value === null || value === undefined) return '—';
  return `${Math.round(value * 10) / 10}%`;
}

/* ------------------------------ Filter/sort ------------------------------- */
const classOptions = computed(() => {
  const set = new Set();
  submissions.value.forEach((item) => {
    const value = String(item.className || '').trim();
    if (value) set.add(value);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ms'));
});

const hasFilter = computed(() => !!search.value.trim() || classFilter.value !== 'all');

const filteredSubmissions = computed(() => {
  const term = search.value.trim().toLowerCase();
  const list = submissions.value.filter((item) => {
    if (classFilter.value !== 'all' && String(item.className || '').trim() !== classFilter.value) return false;
    if (!term) return true;
    return [item.name, item.matric, item.className].some((value) =>
      String(value || '').toLowerCase().includes(term)
    );
  });
  const scoreOf = (item) =>
    item.score === null || item.score === undefined || item.score === '' || Number.isNaN(Number(item.score))
      ? -Infinity
      : Number(item.score);
  const sorted = list.slice();
  switch (sortBy.value) {
    case 'oldest':
      sorted.sort((a, b) => String(a.submittedAt || '').localeCompare(String(b.submittedAt || '')));
      break;
    case 'name':
      sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ms', { sensitivity: 'base' }));
      break;
    case 'matric':
      sorted.sort((a, b) =>
        String(a.matric || '').localeCompare(String(b.matric || ''), 'ms', { numeric: true })
      );
      break;
    case 'score-desc':
      sorted.sort((a, b) => scoreOf(b) - scoreOf(a));
      break;
    case 'score-asc':
      sorted.sort((a, b) => scoreOf(a) - scoreOf(b));
      break;
    case 'newest':
    default:
      sorted.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
      break;
  }
  return sorted;
});

function clearFilters() {
  search.value = '';
  classFilter.value = 'all';
}

/* --------------------------------- Detail --------------------------------- */
async function fetchDetail(sub) {
  const key = String(sub.row);
  if (detailCache.value[key]) return detailCache.value[key];
  const response = await api.adminResultDetail(props.token, sub.row);
  detailCache.value = { ...detailCache.value, [key]: response };
  return response;
}

const detailSubmission = computed(() => (detailData.value && detailData.value.submission) || null);
const modalDetails = computed(() => normalizeDetails((detailData.value && detailData.value.details) || []));
const detailSubtitle = computed(() => {
  const sub = detailSubmission.value;
  if (!sub) return '';
  const parts = [sub.name, sub.matric, sub.className ? `Kelas ${sub.className}` : ''].filter(Boolean);
  return parts.join(' · ');
});

async function openDetail(sub) {
  if (!sub) return;
  detailData.value = { submission: sub, details: [] };
  detailError.value = '';
  detailOpen.value = true;
  detailLoading.value = true;
  try {
    detailData.value = await fetchDetail(sub);
  } catch (error) {
    if (isAuthError(error)) {
      detailOpen.value = false;
      emit('auth-error', error);
      return;
    }
    detailError.value = (error && error.message) || 'Gagal memuatkan butiran keputusan.';
  } finally {
    detailLoading.value = false;
  }
}

function retryDetail() {
  const sub = detailSubmission.value;
  if (sub) openDetail(sub);
}

function closeDetail() {
  if (detailLoading.value) return;
  detailOpen.value = false;
}

function detailStatus(detail) {
  if (detail.selected === null) {
    return { label: 'Tidak dijawab', cls: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200' };
  }
  if (detail.isCorrect) {
    return { label: 'Betul', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' };
  }
  return { label: 'Salah', cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' };
}

function optionClass(detail, index) {
  const isCorrect = detail.correct === index;
  const isSelected = detail.selected === index;
  if (isCorrect) return 'border-emerald-300 bg-emerald-50/80 text-emerald-900';
  if (isSelected) return 'border-rose-300 bg-rose-50/80 text-rose-900';
  return 'border-slate-200 bg-white text-slate-600';
}

/* -------------------------------- PDF / ZIP ------------------------------- */
async function downloadOne(sub) {
  if (!sub || zipBusy.value || pdfBusyRow.value !== null) return;
  pdfBusyRow.value = sub.row;
  try {
    const data = await fetchDetail(sub);
    const entry = (data && data.submission) || sub;
    const { downloadResultPdf } = await import('../../lib/pdf.js');
    await downloadResultPdf({
      submission: entry,
      details: (data && data.details) || [],
      sessionName: sessionNameFor(entry.sessionId || sub.sessionId)
    });
    toastSuccess(`PDF ${sub.name || sub.matric} berjaya dijana.`, 3000);
  } catch (error) {
    if (isAuthError(error)) {
      emit('auth-error', error);
      return;
    }
    toastError((error && error.message) || 'Gagal menjana PDF.', 5000);
  } finally {
    pdfBusyRow.value = null;
  }
}

function zipTimestamp() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

async function downloadAllZip() {
  if (zipBusy.value || pdfBusyRow.value !== null) return;
  const list = filteredSubmissions.value.slice();
  if (!list.length) {
    toastError('Tiada keputusan untuk dimuat turun.', 4000);
    return;
  }
  zipBusy.value = true;
  zipFailures.value = [];
  zipProgress.value = { current: 0, total: list.length };
  try {
    const pdfLib = await import('../../lib/pdf.js');
    const { zipSync } = await import('fflate');
    const files = {};
    const failures = [];

    for (let index = 0; index < list.length; index += 1) {
      const sub = list[index];
      zipProgress.value = { current: index + 1, total: list.length };
      // Let the browser repaint the progress label between PDF renders.
      await new Promise((resolve) => setTimeout(resolve, 0));
      try {
        const data = await fetchDetail(sub);
        const entry = (data && data.submission) || sub;
        const sessionName = sessionNameFor(entry.sessionId || sub.sessionId);
        const bytes = await pdfLib.buildAnswerScriptPdfBytes({
          submission: entry,
          details: (data && data.details) || [],
          sessionName
        });
        const no = String(index + 1).padStart(2, '0');
        const base = `${no}_${sanitizeFilenamePart(sub.matric)}_${sanitizeFilenamePart(sub.name)}`;
        let filename = `${base}.pdf`;
        let suffix = 2;
        while (Object.prototype.hasOwnProperty.call(files, filename)) {
          filename = `${base}_${suffix}.pdf`;
          suffix += 1;
        }
        files[filename] = bytes;
      } catch (error) {
        if (isAuthError(error)) {
          emit('auth-error', error);
          return;
        }
        failures.push({
          name: sub.name || '-',
          matric: sub.matric || '-',
          message: (error && error.message) || 'Gagal dijana.'
        });
      }
    }

    const count = Object.keys(files).length;
    if (!count) {
      zipFailures.value = failures;
      toastError('Semua PDF gagal dijana. Sila cuba lagi.', 5000);
      return;
    }

    const zipped = zipSync(files);
    const sessionPart =
      selectedSession.value === 'all'
        ? 'Semua_Sesi'
        : sanitizeFilenamePart(sessionNameFor(selectedSession.value) || 'Sesi');
    const zipName = `Skrip_Jawapan_${sessionPart}_${zipTimestamp()}.zip`;
    pdfLib.downloadBlob(new Blob([zipped], { type: 'application/zip' }), zipName);
    zipFailures.value = failures;
    if (failures.length) {
      toastInfo(
        `${count} skrip jawapan dimasukkan ke dalam ZIP. ${failures.length} pelajar gagal dijana.`,
        5500
      );
    } else {
      toastSuccess(`${count} skrip jawapan berjaya dimuat turun dalam ZIP.`, 4200);
    }
  } catch (error) {
    if (isAuthError(error)) {
      emit('auth-error', error);
      return;
    }
    toastError((error && error.message) || 'Gagal menjana fail ZIP.', 5000);
  } finally {
    zipBusy.value = false;
    zipProgress.value = { current: 0, total: 0 };
  }
}

defineExpose({ reload: () => loadResults(selectedSession.value || activeSessionId.value) });

onMounted(() => {
  loadResults(selectedSession.value || props.activeSessionId);
});
</script>

<template>
  <div class="space-y-5">
    <!-- Toolbar -->
    <section class="card p-5 sm:p-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex items-start gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <ChartColumnBig class="h-5 w-5" />
          </span>
          <div class="min-w-0">
            <h2 class="panel-title">Keputusan Ujian</h2>
            <p class="panel-subtitle">
              Semak keputusan mengikut sesi, buka butiran jawapan pelajar dan muat turun skrip jawapan PDF.
            </p>
          </div>
        </div>

        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div class="relative min-w-0 sm:w-72">
            <Layers class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <select
              id="results-session"
              v-model="selectedSession"
              class="input pl-10"
              aria-label="Pilih sesi"
              :disabled="loading || zipBusy"
              @change="onSessionChange"
            >
              <option v-for="item in sessions" :key="item.id" :value="item.id">
                {{ item.name }} — {{ item.status === 'aktif' ? 'Aktif' : 'Arkib' }}
              </option>
              <option value="all">Semua Sesi (Gabungan)</option>
            </select>
          </div>
          <button
            type="button"
            class="btn-secondary shrink-0"
            :disabled="loading || zipBusy"
            title="Muat semula keputusan"
            @click="loadResults(selectedSession)"
          >
            <RefreshCw class="h-4 w-4" :class="loading ? 'animate-spin' : ''" />
            Muat Semula
          </button>
        </div>
      </div>
    </section>

    <!-- Stats -->
    <section class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan statistik">
      <div class="card p-4 sm:p-5">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Responden</p>
          <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <Users class="h-4 w-4" />
          </span>
        </div>
        <p class="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 sm:text-3xl">
          {{ stats.respondents }}
        </p>
        <p class="mt-1 text-xs font-medium text-slate-400">pelajar menjawab · {{ sessionLabel }}</p>
      </div>
      <div class="card p-4 sm:p-5">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Purata Markah</p>
          <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-100">
            <ChartColumnBig class="h-4 w-4" />
          </span>
        </div>
        <p class="mt-2 flex items-baseline gap-1.5 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 sm:text-3xl">
          {{ formatAvg(stats.avgScore) }}
          <span class="text-xs font-bold text-slate-400">/ 20</span>
        </p>
        <p class="mt-1 text-xs font-medium text-slate-400">
          Purata peratusan: <span class="font-bold text-slate-600">{{ formatPct(stats.avgPercentage) }}</span>
        </p>
      </div>
      <div class="card p-4 sm:p-5">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Markah Tertinggi</p>
          <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100">
            <Trophy class="h-4 w-4" />
          </span>
        </div>
        <p class="mt-2 flex items-baseline gap-1.5 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 sm:text-3xl">
          {{ stats.highest === null ? '—' : formatScore(stats.highest) }}
          <span v-if="stats.highest !== null" class="text-xs font-bold text-slate-400">/ 20</span>
        </p>
        <p class="mt-1 text-xs font-medium text-slate-400">
          Peratusan tertinggi: <span class="font-bold text-slate-600">{{ formatPct(stats.highestPct) }}</span>
        </p>
      </div>
      <div class="card p-4 sm:p-5">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Markah Terendah</p>
          <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-700 ring-1 ring-rose-100">
            <Target class="h-4 w-4" />
          </span>
        </div>
        <p class="mt-2 flex items-baseline gap-1.5 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 sm:text-3xl">
          {{ stats.lowest === null ? '—' : formatScore(stats.lowest) }}
          <span v-if="stats.lowest !== null" class="text-xs font-bold text-slate-400">/ 20</span>
        </p>
        <p class="mt-1 text-xs font-medium text-slate-400">
          Peratusan terendah: <span class="font-bold text-slate-600">{{ formatPct(stats.lowestPct) }}</span>
        </p>
      </div>
    </section>

    <!-- ZIP failures -->
    <section
      v-if="zipFailures.length"
      class="card border-rose-200 p-4 sm:p-5"
      role="alert"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-start gap-2.5">
          <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div class="min-w-0">
            <p class="text-sm font-bold text-rose-800">
              {{ zipFailures.length }} skrip jawapan gagal dijana semasa muat turun ZIP
            </p>
            <ul class="mt-1.5 space-y-0.5 text-xs leading-relaxed text-rose-700">
              <li v-for="(item, index) in zipFailures.slice(0, 20)" :key="index">
                {{ item.name }} ({{ item.matric }}): {{ item.message }}
              </li>
              <li v-if="zipFailures.length > 20">… dan {{ zipFailures.length - 20 }} lagi.</li>
            </ul>
            <p class="mt-1.5 text-[11px] text-rose-600">
              Fail yang berjaya tetap dimuat turun dalam ZIP. Cuba muat turun semula bagi pelajar yang gagal.
            </p>
          </div>
        </div>
        <button
          type="button"
          class="btn-icon shrink-0"
          aria-label="Tutup senarai kegagalan"
          @click="zipFailures = []"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </section>

    <!-- Results list -->
    <section class="card overflow-hidden">
      <!-- Filters -->
      <div class="border-b border-slate-100 p-4 sm:p-5">
        <div class="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div class="flex flex-col gap-2 sm:flex-row sm:items-center xl:flex-1">
            <div class="relative min-w-0 flex-1">
              <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                v-model="search"
                class="input pl-10"
                type="search"
                placeholder="Cari nama, matrik atau kelas..."
                aria-label="Cari keputusan pelajar"
              />
            </div>
            <select
              v-model="classFilter"
              class="input sm:w-44"
              aria-label="Tapis kelas"
              :disabled="loading"
            >
              <option value="all">Semua Kelas</option>
              <option v-for="item in classOptions" :key="item" :value="item">Kelas {{ item }}</option>
            </select>
            <select
              v-model="sortBy"
              class="input sm:w-52"
              aria-label="Susun keputusan"
              :disabled="loading"
            >
              <option value="newest">Terbaharu Dahulu</option>
              <option value="oldest">Terawal Dahulu</option>
              <option value="score-desc">Markah Tertinggi</option>
              <option value="score-asc">Markah Terendah</option>
              <option value="name">Nama (A–Z)</option>
              <option value="matric">Matrik</option>
            </select>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold tabular-nums text-slate-600 ring-1 ring-slate-200">
              {{ filteredSubmissions.length }} / {{ submissions.length }} keputusan
            </span>
            <button
              type="button"
              class="btn-primary"
              data-testid="zip-download"
              :disabled="zipBusy || loading || filteredSubmissions.length === 0 || pdfBusyRow !== null"
              @click="downloadAllZip"
            >
              <template v-if="zipBusy">
                <AppSpinner size="h-4 w-4" />
                Menjana {{ zipProgress.current }}/{{ zipProgress.total }}…
              </template>
              <template v-else>
                <FileDown class="h-4 w-4" />
                Muat Turun Semua (ZIP)
              </template>
            </button>
          </div>
        </div>
        <p class="mt-2 text-xs leading-relaxed text-slate-400">
          "Muat Turun Semua" menjana fail PDF bagi
          <strong class="font-semibold text-slate-500">{{ filteredSubmissions.length }} keputusan</strong> yang
          dipaparkan sekarang, mengikut susunan semasa.
        </p>
      </div>

      <!-- Loading -->
      <div v-if="loading && !hasLoaded" class="flex items-center justify-center gap-3 px-6 py-14 text-sm font-medium text-slate-500">
        <AppSpinner size="h-5 w-5 text-emerald-700" />
        Memuatkan keputusan...
      </div>

      <!-- Load error -->
      <div v-else-if="loadError && !loading" class="flex flex-col items-center px-6 py-12 text-center">
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <AlertTriangle class="h-5 w-5" />
        </span>
        <h3 class="mt-3 text-base font-bold text-slate-900">Keputusan tidak dapat dimuatkan</h3>
        <p class="mt-1.5 max-w-md text-sm text-slate-500">{{ loadError }}</p>
        <button type="button" class="btn-primary mt-5" @click="loadResults(selectedSession)">
          <RefreshCw class="h-4 w-4" />
          Cuba Lagi
        </button>
      </div>

      <!-- Empty session -->
      <div v-else-if="hasLoaded && submissions.length === 0" class="flex flex-col items-center px-6 py-14 text-center">
        <span class="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-100">
          <ChartColumnBig class="h-6 w-6" />
        </span>
        <h3 class="mt-4 text-base font-bold text-slate-900">Tiada keputusan untuk {{ sessionLabel }}</h3>
        <p class="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
          Keputusan pelajar akan dipaparkan di sini selepas mereka menghantar ujian dalam sesi ini. Pilih sesi lain
          atau "Semua Sesi" untuk melihat rekod yang diarkibkan.
        </p>
      </div>

      <!-- No filter matches -->
      <div v-else-if="hasLoaded && filteredSubmissions.length === 0" class="flex flex-col items-center px-6 py-12 text-center">
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-100">
          <Search class="h-5 w-5" />
        </span>
        <h3 class="mt-3 text-sm font-bold text-slate-900">Tiada keputusan sepadan</h3>
        <p class="mt-1 text-sm text-slate-500">Cuba kata kunci lain atau kosongkan penapis.</p>
        <button type="button" class="btn-secondary mt-4" @click="clearFilters">
          <X class="h-4 w-4" />
          Kosongkan Penapis
        </button>
      </div>

      <template v-else-if="hasLoaded">
        <!-- Desktop table -->
        <div class="hidden overflow-x-auto scrollbar-thin md:block">
          <table class="w-full min-w-[920px] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th class="w-12 px-3 py-3 text-center font-bold">#</th>
                <th class="min-w-[200px] px-3 py-3 font-bold">Pelajar</th>
                <th class="min-w-[96px] px-3 py-3 font-bold">Kelas</th>
                <th class="min-w-[112px] px-3 py-3 font-bold">Markah</th>
                <th class="min-w-[96px] px-3 py-3 font-bold">Betul / Salah</th>
                <th class="min-w-[88px] px-3 py-3 font-bold">Masa</th>
                <th class="min-w-[150px] px-3 py-3 font-bold">Tarikh Hantar</th>
                <th v-if="selectedSession === 'all'" class="min-w-[120px] px-3 py-3 font-bold">Sesi</th>
                <th class="min-w-[176px] px-3 py-3 text-right font-bold">Tindakan</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr
                v-for="(sub, index) in filteredSubmissions"
                :key="`row-${sub.row}`"
                class="transition-colors hover:bg-emerald-50/30"
              >
                <td class="px-3 py-3 text-center text-xs font-semibold tabular-nums text-slate-400">
                  {{ index + 1 }}
                </td>
                <td class="px-3 py-3">
                  <p class="font-bold text-slate-900">{{ sub.name || '-' }}</p>
                  <p class="mt-0.5 font-mono text-[11px] font-semibold text-slate-500">{{ sub.matric || '-' }}</p>
                </td>
                <td class="px-3 py-3">
                  <span class="badge bg-slate-100 text-slate-600">{{ sub.className || '-' }}</span>
                </td>
                <td class="px-3 py-3">
                  <p class="font-extrabold tabular-nums text-slate-900">
                    {{ formatScore(sub.score) }}
                    <span class="text-[11px] font-semibold text-slate-400">/ 20</span>
                  </p>
                  <p class="mt-0.5 text-[11px] font-bold tabular-nums text-emerald-700">
                    {{ sub.percentage === null || sub.percentage === undefined ? '-' : sub.percentage }}%
                  </p>
                </td>
                <td class="px-3 py-3 text-xs font-semibold tabular-nums text-slate-600">
                  <span class="text-emerald-700">{{ sub.correct ?? 0 }}</span>
                  <span class="text-slate-300"> / </span>
                  <span class="text-rose-600">{{ sub.incorrect ?? 0 }}</span>
                  <p class="mt-0.5 text-[11px] font-medium text-slate-400">
                    {{ sub.hasDetails ? 'Ada butiran' : sub.legacy ? 'Rekod lama' : 'Tiada butiran' }}
                  </p>
                </td>
                <td class="whitespace-nowrap px-3 py-3 text-xs font-medium text-slate-600">{{ sub.time || '-' }}</td>
                <td class="whitespace-nowrap px-3 py-3 text-xs font-medium text-slate-600">
                  {{ formatDateTime(sub.submittedAt) }}
                </td>
                <td v-if="selectedSession === 'all'" class="px-3 py-3 text-xs font-medium text-slate-600">
                  {{ sessionNameFor(sub.sessionId) || sub.sessionId || '-' }}
                </td>
                <td class="px-3 py-3">
                  <div class="flex items-center justify-end gap-1.5">
                    <button type="button" class="btn-secondary !min-h-10 !px-3 !py-1.5 text-xs" @click="openDetail(sub)">
                      <Eye class="h-3.5 w-3.5" />
                      Butiran
                    </button>
                    <button
                      type="button"
                      class="btn-primary !min-h-10 !px-3 !py-1.5 text-xs"
                      :aria-label="`Muat turun PDF ${sub.name || sub.matric}`"
                      :disabled="zipBusy || (pdfBusyRow !== null && pdfBusyRow !== sub.row)"
                      @click="downloadOne(sub)"
                    >
                      <template v-if="pdfBusyRow === sub.row">
                        <AppSpinner size="h-3.5 w-3.5" />
                        Menjana...
                      </template>
                      <template v-else>
                        <FileDown class="h-3.5 w-3.5" />
                        PDF
                      </template>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Mobile cards -->
        <div class="divide-y divide-slate-100 md:hidden">
          <article
            v-for="sub in filteredSubmissions"
            :key="`card-${sub.row}`"
            class="p-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-bold text-slate-900">{{ sub.name || '-' }}</p>
                <p class="mt-0.5 font-mono text-xs font-semibold text-slate-500">{{ sub.matric || '-' }}</p>
                <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <span class="badge bg-slate-100 text-slate-600">Kelas {{ sub.className || '-' }}</span>
                  <span
                    v-if="selectedSession === 'all'"
                    class="badge bg-slate-100 text-slate-600"
                  >
                    {{ sessionNameFor(sub.sessionId) || sub.sessionId || '-' }}
                  </span>
                </div>
              </div>
              <div class="shrink-0 rounded-xl bg-emerald-50 px-3 py-2 text-center ring-1 ring-emerald-100">
                <p class="text-lg font-extrabold leading-none tabular-nums text-emerald-900">
                  {{ formatScore(sub.score) }}<span class="text-[10px] font-semibold text-emerald-700">/20</span>
                </p>
                <p class="mt-1 text-[10px] font-bold tabular-nums text-emerald-700">
                  {{ sub.percentage === null || sub.percentage === undefined ? '-' : sub.percentage }}%
                </p>
              </div>
            </div>

            <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-500">
              <span><strong class="text-emerald-700">{{ sub.correct ?? 0 }}</strong> betul</span>
              <span><strong class="text-rose-600">{{ sub.incorrect ?? 0 }}</strong> salah</span>
              <span>Masa {{ sub.time || '-' }}</span>
              <span>{{ formatDateTime(sub.submittedAt) }}</span>
            </div>

            <div class="mt-3 grid grid-cols-2 gap-2">
              <button type="button" class="btn-secondary" @click="openDetail(sub)">
                <Eye class="h-4 w-4" />
                Butiran
              </button>
              <button
                type="button"
                class="btn-primary"
                :aria-label="`Muat turun PDF ${sub.name || sub.matric}`"
                :disabled="zipBusy || (pdfBusyRow !== null && pdfBusyRow !== sub.row)"
                @click="downloadOne(sub)"
              >
                <template v-if="pdfBusyRow === sub.row">
                  <AppSpinner size="h-4 w-4" />
                  Menjana...
                </template>
                <template v-else>
                  <FileDown class="h-4 w-4" />
                  Muat Turun PDF
                </template>
              </button>
            </div>
          </article>
        </div>

        <!-- Footer info -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3 text-xs text-slate-500 sm:px-5">
          <span>
            Menunjukkan <strong class="font-bold text-slate-700">{{ filteredSubmissions.length }}</strong> daripada
            {{ submissions.length }} keputusan · {{ sessionLabel }}
          </span>
          <button
            v-if="hasFilter"
            type="button"
            class="font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-900"
            @click="clearFilters"
          >
            Kosongkan penapis
          </button>
        </div>
      </template>
    </section>

    <!-- Detail modal -->
    <AppModal
      :open="detailOpen"
      title="Butiran Keputusan"
      :subtitle="detailSubtitle"
      max-width="max-w-3xl"
      @close="closeDetail"
    >
      <div v-if="detailLoading" class="flex items-center justify-center gap-3 px-4 py-12 text-sm font-medium text-slate-500">
        <AppSpinner size="h-5 w-5 text-emerald-700" />
        Memuatkan butiran jawapan...
      </div>

      <div v-else-if="detailError" class="space-y-4 py-4 text-center">
        <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <AlertTriangle class="h-5 w-5" />
        </span>
        <p class="text-sm text-slate-600">{{ detailError }}</p>
        <button type="button" class="btn-secondary" @click="retryDetail">
          <RefreshCw class="h-4 w-4" />
          Cuba Lagi
        </button>
      </div>

      <div v-else-if="detailData" class="space-y-4">
        <!-- Summary -->
        <div v-if="detailSubmission" class="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-base font-extrabold text-slate-900">{{ detailSubmission.name || '-' }}</p>
              <p class="mt-0.5 text-xs font-semibold text-slate-500">
                <span class="font-mono">{{ detailSubmission.matric || '-' }}</span>
                · Kelas {{ detailSubmission.className || '-' }}
                · {{ sessionNameFor(detailSubmission.sessionId) || detailSubmission.sessionId || '-' }}
              </p>
              <p class="mt-1 text-xs text-slate-500">
                {{ formatDateTime(detailSubmission.submittedAt) }} · Masa {{ detailSubmission.time || '-' }} ·
                {{ detailSubmission.mode === 'exam' ? 'Mod Peperiksaan' : 'Mod Latihan' }}
              </p>
              <span
                v-if="detailSubmission.legacy"
                class="badge mt-2 bg-amber-50 text-amber-800 ring-1 ring-amber-200"
              >
                <AlertTriangle class="h-3 w-3" />
                Rekod lama tidak disahkan
              </span>
            </div>
            <div class="shrink-0 rounded-xl bg-white px-4 py-3 text-center ring-1 ring-emerald-100">
              <p class="text-2xl font-extrabold leading-none tabular-nums text-emerald-900">
                {{ formatScore(detailSubmission.score) }}
                <span class="text-xs font-semibold text-emerald-700">/ 20</span>
              </p>
              <p class="mt-1.5 text-xs font-bold tabular-nums text-emerald-700">
                {{ detailSubmission.percentage === null || detailSubmission.percentage === undefined ? '-' : detailSubmission.percentage }}%
              </p>
              <p class="mt-1 text-[11px] font-medium text-slate-500">
                {{ detailSubmission.correct ?? 0 }} betul · {{ detailSubmission.incorrect ?? 0 }} salah
              </p>
            </div>
          </div>
        </div>

        <!-- No details note -->
        <div
          v-if="modalDetails.length === 0"
          class="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600"
        >
          <Info class="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <p>
            Butiran jawapan terperinci tidak tersedia untuk rekod ini. Rekod lama yang dihantar tanpa pengesahan
            pelayan tidak menyimpan maklumat soalan dan pilihan jawapan.
          </p>
        </div>

        <!-- Per-question review -->
        <div v-else class="space-y-3">
          <div
            v-for="(detail, index) in modalDetails"
            :key="index"
            class="rounded-2xl border border-slate-200 bg-white p-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="flex min-w-0 items-start gap-2.5">
                <span
                  class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold"
                  :class="
                    detail.selected === null
                      ? 'bg-slate-100 text-slate-500'
                      : detail.isCorrect
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-700'
                  "
                >
                  {{ index + 1 }}
                </span>
                <p class="min-w-0 font-arabic text-lg leading-loose text-slate-900" dir="auto">
                  <template v-if="detail.question">{{ detail.question }}</template>
                  <span v-else class="font-sans text-sm italic text-slate-400">Teks soalan tidak tersedia</span>
                </p>
              </div>
              <span class="badge shrink-0" :class="detailStatus(detail).cls">
                {{ detailStatus(detail).label }}
              </span>
            </div>

            <div v-if="detail.options.length" class="mt-3 grid gap-2 sm:grid-cols-2">
              <div
                v-for="(option, oi) in detail.options"
                :key="oi"
                class="flex items-start gap-2 rounded-xl border px-3 py-2 text-sm"
                :class="optionClass(detail, oi)"
              >
                <span class="mt-0.5 shrink-0 text-xs font-extrabold">{{ DETAIL_LETTERS_LATIN[oi] || oi + 1 }}.</span>
                <span class="min-w-0 flex-1 font-arabic text-base leading-relaxed" dir="auto">{{ option }}</span>
                <span
                  v-if="detail.correct === oi || detail.selected === oi"
                  class="shrink-0 text-[10px] font-bold uppercase tracking-wide"
                  :class="detail.correct === oi ? 'text-emerald-700' : 'text-rose-700'"
                >
                  {{ detail.correct === oi ? 'Betul' : 'Dipilih' }}
                </span>
              </div>
            </div>
            <div v-else class="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <div class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <p class="font-bold uppercase tracking-wide text-slate-400">Jawapan pelajar</p>
                <p class="mt-1 font-semibold text-slate-700" dir="auto">
                  {{ detailOptionText(detail, detail.selected, DETAIL_LETTERS_LATIN) }}
                </p>
              </div>
              <div class="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <p class="font-bold uppercase tracking-wide text-emerald-700">Jawapan betul</p>
                <p class="mt-1 font-semibold text-emerald-900" dir="auto">
                  {{ detailOptionText(detail, detail.correct, DETAIL_LETTERS_LATIN) }}
                </p>
              </div>
            </div>

            <div
              v-if="detail.explanation"
              class="mt-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-100"
            >
              <span class="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Keterangan</span>
              <span dir="auto">{{ detail.explanation }}</span>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn-secondary" :disabled="detailLoading" @click="closeDetail">Tutup</button>
        <button
          v-if="detailData && detailSubmission"
          type="button"
          class="btn-primary"
          :disabled="detailLoading || !!detailError || zipBusy || (pdfBusyRow !== null && pdfBusyRow !== detailSubmission.row)"
          @click="downloadOne(detailSubmission)"
        >
          <template v-if="pdfBusyRow === detailSubmission.row">
            <AppSpinner size="h-4 w-4" />
            Menjana PDF...
          </template>
          <template v-else>
            <FileDown class="h-4 w-4" />
            Muat Turun PDF
          </template>
        </button>
      </template>
    </AppModal>
  </div>
</template>
