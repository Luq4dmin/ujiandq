<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  ListChecks,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Upload,
  Save,
  RotateCcw,
  AlertTriangle,
  Lock,
  ClipboardPaste,
  RefreshCw,
  Check,
  Layers,
  GripVertical,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown
} from '@lucide/vue';
import AppModal from '../AppModal.vue';
import AppSpinner from '../AppSpinner.vue';
import { api } from '../../lib/api';
import {
  MAX_EXPLANATION_LENGTH,
  MAX_OPTION_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_QUESTIONS,
  newQuestionKey,
  normalizeQuestion,
  parseQuestionsText,
  questionFromImport,
  questionToApi,
  questionsFromApi,
  questionsSignature,
  validateQuestions
} from '../../lib/questions';
import { toastError, toastInfo, toastSuccess } from '../../lib/toast';

const props = defineProps({
  token: { type: String, required: true },
  sessions: { type: Array, default: () => [] },
  activeSessionId: { type: String, default: '' }
});
const emit = defineEmits(['dirty-change', 'auth-error', 'session-info']);

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const loading = ref(true);
const loadError = ref('');
const loaded = ref(false);
const rows = ref([]);
const savedRows = ref([]);
const baseline = ref('[]');
const saving = ref(false);
const activeAttempts = ref(0);
const session = ref({});
const showErrors = ref(false);

/* Session picker — questions are edited per session (each is its own paper). */
const selectedSessionId = ref(String(props.activeSessionId || ''));
const sessionOptions = computed(() =>
  (Array.isArray(props.sessions) ? props.sessions : []).filter(
    (item) => item && item.id && String(item.statusRaw || 'aktif') !== 'arkib'
  )
);
const sessionPickerDisabled = computed(() => sessionOptions.value.length <= 1 || readOnly.value);

// Keep the selection valid: follow the active session initially, and switch
// away only when the current pick disappears (e.g. it was archived elsewhere).
watch([() => props.activeSessionId, sessionOptions], () => {
  const opts = sessionOptions.value;
  const current = selectedSessionId.value;
  if (current && opts.some((item) => item.id === current)) return;
  const activeId = String(props.activeSessionId || '');
  const next = opts.some((item) => item.id === activeId)
    ? activeId
    : String((opts[0] && opts[0].id) || '');
  if (next !== current) {
    selectedSessionId.value = next;
    loadQuestions();
  }
});

function onSessionSelect(event) {
  const next = String(event.target.value || '');
  if (next === selectedSessionId.value) return;
  if (dirty.value && !window.confirm('Terdapat perubahan soalan yang belum disimpan. Menukar sesi akan membuang perubahan tersebut. Teruskan?')) {
    event.target.value = selectedSessionId.value;
    return;
  }
  selectedSessionId.value = next;
  loadQuestions();
}

const locked = computed(() => Number(activeAttempts.value || 0) > 0);
const readOnly = computed(() => locked.value || saving.value);
const dirty = computed(() => loaded.value && questionsSignature(rows.value) !== baseline.value);
const atLimit = computed(() => rows.value.length >= MAX_QUESTIONS);

/** Expanded card keys — collapsed by default for easier scanning. */
const expanded = ref({});
const dragFromIndex = ref(-1);
const dragOverIndex = ref(-1);

watch(dirty, (value) => {
  emit('dirty-change', value);
  if (!value) showErrors.value = false;
});

function isAuthError(error) {
  return !!error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET');
}

function rowProblems(row) {
  const clean = normalizeQuestion(row);
  const problems = [];
  if (!clean.q) problems.push('Teks soalan diperlukan.');
  else if (clean.q.length > MAX_QUESTION_LENGTH) problems.push('Teks soalan terlalu panjang.');
  for (let i = 0; i < 4; i += 1) {
    if (!clean.options[i]) problems.push(`Pilihan ${OPTION_LETTERS[i]} diperlukan.`);
    else if (clean.options[i].length > MAX_OPTION_LENGTH) {
      problems.push(`Pilihan ${OPTION_LETTERS[i]} terlalu panjang.`);
    }
  }
  if (clean.correct < 0) problems.push('Tandakan satu jawapan betul.');
  if (clean.explanation.length > MAX_EXPLANATION_LENGTH) problems.push('Keterangan terlalu panjang.');
  return problems;
}

const problemMap = computed(() => {
  const map = new Map();
  rows.value.forEach((row) => {
    const problems = rowProblems(row);
    if (problems.length) map.set(row._key, problems);
  });
  return map;
});

const errorCount = computed(() => problemMap.value.size);
const validationErrors = computed(() => validateQuestions(rows.value));

function applySession(next) {
  if (!next || typeof next !== 'object') return;
  session.value = next;
  emit('session-info', next);
}

function applyQuestionsFromServer(list, meta) {
  const serverList = Array.isArray(list) ? list : [];
  rows.value = questionsFromApi(serverList);
  savedRows.value = questionsFromApi(serverList);
  baseline.value = questionsSignature(rows.value);
  loaded.value = true;
  showErrors.value = false;
  expanded.value = {};
  dragFromIndex.value = -1;
  dragOverIndex.value = -1;
  if (meta) {
    if (meta.activeAttempts !== undefined) activeAttempts.value = Number(meta.activeAttempts) || 0;
    if (meta.session) applySession(meta.session);
  }
  emit('dirty-change', false);
}

function isExpanded(key) {
  return !!expanded.value[key];
}

function setExpanded(key, value) {
  if (!key) return;
  expanded.value = { ...expanded.value, [key]: !!value };
}

function toggleExpanded(key) {
  setExpanded(key, !isExpanded(key));
}

function expandAll() {
  const next = {};
  rows.value.forEach((row) => {
    next[row._key] = true;
  });
  expanded.value = next;
}

function collapseAll() {
  expanded.value = {};
}

function expandProblemRows() {
  const next = { ...expanded.value };
  rows.value.forEach((row) => {
    if (problemMap.value.has(row._key)) next[row._key] = true;
  });
  expanded.value = next;
}

function previewText(row) {
  const text = String(row?.q || '').trim();
  if (!text) return 'Soalan belum diisi — klik untuk sunting';
  return text;
}

function filledOptionCount(row) {
  const options = Array.isArray(row?.options) ? row.options : [];
  return options.filter((opt) => String(opt || '').trim()).length;
}

async function loadQuestions({ silent = false } = {}) {
  if (!silent) {
    loading.value = true;
    loadError.value = '';
  }
  try {
    const response = await api.adminGetQuestions(props.token, selectedSessionId.value);
    applyQuestionsFromServer(response.questions || [], {
      activeAttempts: response.activeAttempts,
      session: response.session
    });
    loadError.value = '';
  } catch (error) {
    if (isAuthError(error)) {
      emit('auth-error', error);
      return;
    }
    if (!silent) loadError.value = (error && error.message) || 'Gagal memuatkan soalan.';
  } finally {
    loading.value = false;
  }
}

async function refreshStatus() {
  try {
    const response = await api.adminGetQuestions(props.token, selectedSessionId.value);
    activeAttempts.value = Number(response.activeAttempts) || 0;
    if (response.session) applySession(response.session);
  } catch {
    /* keep current lock state */
  }
}

/* ------------------------------- Editing --------------------------------- */
function addQuestion() {
  if (readOnly.value) return;
  if (atLimit.value) {
    toastError(`Bilangan soalan telah mencapai had ${MAX_QUESTIONS}.`, 4200);
    return;
  }
  const row = {
    _key: newQuestionKey(),
    q: '',
    options: ['', '', '', ''],
    correct: -1,
    explanation: ''
  };
  rows.value.push(row);
  showErrors.value = false;
  setExpanded(row._key, true);
  nextTick(() => {
    const node = document.querySelector(`[data-q-key="${row._key}"] textarea[data-field="q"]`);
    if (node) {
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      node.focus();
    }
  });
}

function removeQuestion(index) {
  if (readOnly.value) return;
  const row = rows.value[index];
  if (!row) return;
  const next = { ...expanded.value };
  delete next[row._key];
  expanded.value = next;
  rows.value.splice(index, 1);
}

function moveQuestion(index, delta) {
  if (readOnly.value) return;
  const target = index + delta;
  if (target < 0 || target >= rows.value.length) return;
  const [item] = rows.value.splice(index, 1);
  rows.value.splice(target, 0, item);
}

function onDragStart(event, index) {
  if (readOnly.value) {
    event.preventDefault();
    return;
  }
  dragFromIndex.value = index;
  dragOverIndex.value = index;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(index));
  try {
    const card = event.currentTarget?.closest?.('[data-q-key]');
    if (card) event.dataTransfer.setDragImage(card, 24, 24);
  } catch {
    /* ignore setDragImage failures */
  }
}

function onDragOver(event, index) {
  if (readOnly.value || dragFromIndex.value < 0) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  if (dragOverIndex.value !== index) dragOverIndex.value = index;
}

function onDrop(event, index) {
  event.preventDefault();
  if (readOnly.value) {
    dragFromIndex.value = -1;
    dragOverIndex.value = -1;
    return;
  }
  const from = dragFromIndex.value;
  dragFromIndex.value = -1;
  dragOverIndex.value = -1;
  if (from < 0 || from === index || from >= rows.value.length) return;
  const [item] = rows.value.splice(from, 1);
  rows.value.splice(index, 0, item);
}

function onDragEnd() {
  dragFromIndex.value = -1;
  dragOverIndex.value = -1;
}

function resetQuestions() {
  if (readOnly.value || !dirty.value) return;
  rows.value = questionsFromApi(savedRows.value);
  showErrors.value = false;
  expanded.value = {};
  toastInfo('Perubahan soalan telah dibatalkan.', 2600);
}

async function saveQuestions() {
  if (saving.value || !dirty.value) return;
  if (locked.value) {
    toastError('Soalan tidak boleh diubah semasa masih ada percubaan aktif.', 4600);
    return;
  }
  showErrors.value = true;
  const errors = validationErrors.value;
  if (errors.length) {
    expandProblemRows();
    toastError(
      errors.length > 1 ? `${errors[0]} (+${errors.length - 1} ralat lain)` : errors[0],
      5500
    );
    return;
  }
  saving.value = true;
  try {
    const payload = rows.value.map(questionToApi);
    const response = await api.adminSaveQuestions(props.token, payload, selectedSessionId.value);
    const serverList = response.questions || [];
    rows.value = questionsFromApi(serverList);
    savedRows.value = questionsFromApi(serverList);
    baseline.value = questionsSignature(rows.value);
    expanded.value = {};
    showErrors.value = false;
    activeAttempts.value =
      response.activeAttempts !== undefined
        ? Number(response.activeAttempts) || 0
        : activeAttempts.value;
    if (response.session) {
      applySession(response.session);
    } else {
      applySession({ ...session.value, questionCount: rows.value.length });
    }
    toastSuccess(`${rows.value.length} soalan berjaya disimpan.`);
  } catch (error) {
    if (isAuthError(error)) {
      emit('auth-error', error);
      return;
    }
    if (error && error.code === 'ACTIVE_ATTEMPTS') {
      await refreshStatus();
      toastError(
        (error && error.message) || 'Soalan tidak boleh diubah semasa masih ada percubaan aktif.',
        5500
      );
      return;
    }
    toastError((error && error.message) || 'Gagal menyimpan soalan.', 5500);
  } finally {
    saving.value = false;
  }
}

/* ----------------------------- Bulk import ------------------------------- */
const showImport = ref(false);
const importText = ref('');
const importAttempted = ref(false);
const importReplace = ref(false);

const parsedImport = computed(() => parseQuestionsText(importText.value));
const importRows = computed(() => parsedImport.value.rows);
const importErrors = computed(() => parsedImport.value.errors);
const importTotalAfter = computed(() => (importReplace.value ? 0 : rows.value.length) + importRows.value.length);
const importOverLimit = computed(() => importTotalAfter.value > MAX_QUESTIONS);
const canImport = computed(
  () => importText.value.trim().length > 0 && importRows.value.length > 0 && !importOverLimit.value && !readOnly.value
);

function openImport() {
  if (readOnly.value) return;
  importText.value = '';
  importAttempted.value = false;
  importReplace.value = false;
  showImport.value = true;
}

function closeImport() {
  if (saving.value) return;
  showImport.value = false;
}

function applyImport() {
  importAttempted.value = true;
  if (!canImport.value) return;
  const incoming = importRows.value.map((row) => questionFromImport(row));
  if (importReplace.value) {
    rows.value = incoming;
    expanded.value = {};
  } else {
    rows.value.push(...incoming);
  }
  showErrors.value = false;
  showImport.value = false;
  const skipped = importErrors.value.length;
  toastInfo(
    skipped > 0
      ? `${incoming.length} soalan diimport, ${skipped} baris tidak sah diabaikan. Tekan Simpan Soalan.`
      : `${incoming.length} soalan diimport ke senarai. Tekan Simpan Soalan untuk menyimpan.`,
    4400
  );
}

function reload() {
  return loadQuestions({ silent: true });
}

defineExpose({ reload, isDirty: () => dirty.value });

onMounted(() => {
  loadQuestions();
});

onBeforeUnmount(() => {
  emit('dirty-change', false);
});
</script>

<template>
  <div class="space-y-5">
    <!-- Toolbar -->
    <section class="card p-5 sm:p-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex items-start gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <ListChecks class="h-5 w-5" />
          </span>
          <div class="min-w-0">
            <h2 class="panel-title">Soalan Ujian</h2>
            <p class="panel-subtitle">
              Tambah, sunting, susun semula (seret atau anak panah) atau import soalan. Tutup kad untuk imbas
              senarai dengan pantas; buka untuk sunting empat pilihan, jawapan betul dan keterangan.
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <label class="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
            <Layers class="h-3.5 w-3.5 text-emerald-600" />
            <span class="sr-only">Pilih sesi untuk disunting</span>
            <select
              class="max-w-[220px] bg-transparent text-sm font-bold text-slate-800 outline-none"
              :value="selectedSessionId"
              :disabled="sessionPickerDisabled"
              @change="onSessionSelect"
            >
              <option v-if="!selectedSessionId" value="">Sesi aktif (lalai)</option>
              <option
                v-for="item in sessionOptions"
                :key="item.id"
                :value="item.id"
              >
                {{ item.name || item.id }}{{ item.status === 'Utama' ? ' (Utama)' : '' }}
              </option>
            </select>
          </label>
          <span class="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800 ring-1 ring-emerald-100">
            <ListChecks class="h-4 w-4" />
            {{ rows.length }} Soalan
          </span>
          <span
            v-if="session.name"
            class="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200"
          >
            <Layers class="h-3.5 w-3.5 text-emerald-600" />
            {{ session.name }}
          </span>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary" :disabled="readOnly" @click="openImport">
          <Upload class="h-4 w-4" />
          Import Soalan
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="add-question"
          :disabled="readOnly || atLimit"
          @click="addQuestion"
        >
          <Plus class="h-4 w-4" />
          Tambah Soalan
        </button>
        <button
          type="button"
          class="btn-ghost"
          :disabled="!rows.length"
          title="Buka semua soalan"
          @click="expandAll"
        >
          <ChevronsUpDown class="h-4 w-4" />
          Buka Semua
        </button>
        <button
          type="button"
          class="btn-ghost"
          :disabled="!rows.length"
          title="Tutup semua soalan"
          @click="collapseAll"
        >
          <ChevronsDownUp class="h-4 w-4" />
          Tutup Semua
        </button>
        <span v-if="atLimit" class="text-xs font-semibold text-amber-700">
          Had maksimum {{ MAX_QUESTIONS }} soalan dicapai.
        </span>
      </div>
      <p v-if="rows.length" class="mt-3 text-xs leading-relaxed text-slate-400">
        Seret ikon pegangan untuk menyusun semula. Klik tajuk soalan untuk buka atau tutup kandungan.
      </p>

      <div
        v-if="locked"
        class="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900"
        data-testid="questions-locked"
      >
        <Lock class="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <strong class="font-bold">{{ activeAttempts }} percubaan sedang aktif</strong> dalam sesi
          {{ session.name || 'semasa' }}. Soalan tidak boleh diubah sehingga semua percubaan tamat atau sesi
          diarkibkan dalam tab <strong class="font-bold">Konfigurasi</strong>.
        </p>
      </div>
    </section>

    <!-- Loading -->
    <section v-if="loading && !loaded" class="card flex items-center justify-center gap-3 p-10 text-sm font-medium text-slate-500">
      <AppSpinner size="h-5 w-5 text-emerald-700" />
      Memuatkan soalan...
    </section>

    <!-- Load error -->
    <section v-else-if="loadError && !loaded" class="card p-8 text-center">
      <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
        <AlertTriangle class="h-5 w-5" />
      </span>
      <h3 class="mt-3 text-base font-bold text-slate-900">Soalan tidak dapat dimuatkan</h3>
      <p class="mt-1.5 text-sm text-slate-500">{{ loadError }}</p>
      <button type="button" class="btn-primary mt-5" @click="loadQuestions()">
        <RefreshCw class="h-4 w-4" />
        Cuba Lagi
      </button>
    </section>

    <!-- Empty state -->
    <section v-else-if="loaded && rows.length === 0" class="card flex flex-col items-center px-6 py-14 text-center">
      <span class="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
        <ListChecks class="h-6 w-6" />
      </span>
      <h3 class="mt-4 text-base font-bold text-slate-900">Belum ada soalan</h3>
      <p class="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
        Tambah soalan satu per satu atau import senarai penuh daripada Excel / Google Sheets (TSV/CSV) untuk
        memulakan set soalan sesi ini.
      </p>
      <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button type="button" class="btn-secondary" :disabled="readOnly" @click="openImport">
          <Upload class="h-4 w-4" />
          Import Soalan
        </button>
        <button type="button" class="btn-primary" :disabled="readOnly" @click="addQuestion">
          <Plus class="h-4 w-4" />
          Tambah Soalan Pertama
        </button>
      </div>
    </section>

    <!-- Question list -->
    <div v-else class="space-y-3" @dragover.prevent>
      <article
        v-for="(row, index) in rows"
        :key="row._key"
        :data-q-key="row._key"
        class="card overflow-hidden transition"
        :class="[
          showErrors && problemMap.has(row._key) ? 'border-rose-300 ring-1 ring-rose-200' : '',
          dragFromIndex === index ? 'opacity-55 ring-2 ring-emerald-400/60' : '',
          dragOverIndex === index && dragFromIndex >= 0 && dragFromIndex !== index
            ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-[#f6f7f3]'
            : ''
        ]"
        @dragover="onDragOver($event, index)"
        @drop="onDrop($event, index)"
      >
        <!-- Collapsed / header row -->
        <div
          class="flex items-start gap-2 px-3 py-3 sm:gap-3 sm:px-4 sm:py-3.5"
          :class="isExpanded(row._key) ? 'border-b border-slate-100 bg-slate-50/70' : 'bg-white'"
        >
          <button
            type="button"
            class="mt-0.5 inline-flex h-10 w-8 shrink-0 cursor-grab items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
            title="Seret untuk menyusun semula"
            :aria-label="`Seret soalan ${index + 1}`"
            :draggable="!readOnly"
            :disabled="readOnly"
            @click.stop
            @dragstart="onDragStart($event, index)"
            @dragend="onDragEnd"
          >
            <GripVertical class="h-5 w-5" />
          </button>

          <button
            type="button"
            class="min-w-0 flex-1 rounded-xl text-left transition hover:bg-white/80 focus-visible:outline-none"
            :aria-expanded="isExpanded(row._key)"
            :aria-controls="`q-body-${row._key}`"
            @click="toggleExpanded(row._key)"
          >
            <div class="flex items-start gap-2.5 sm:gap-3">
              <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-xs font-extrabold tabular-nums text-white">
                {{ index + 1 }}
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Soalan {{ index + 1 }}
                  </span>
                  <span
                    v-if="row.correct >= 0"
                    class="badge bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  >
                    <Check class="h-3 w-3" />
                    Jawapan {{ OPTION_LETTERS[row.correct] }}
                  </span>
                  <span
                    v-else
                    class="badge bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  >
                    Tiada jawapan betul
                  </span>
                  <span
                    v-if="showErrors && problemMap.has(row._key)"
                    class="badge bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  >
                    <AlertTriangle class="h-3 w-3" />
                    Tidak lengkap
                  </span>
                  <span class="badge bg-slate-50 text-slate-500 ring-1 ring-slate-200">
                    {{ filledOptionCount(row) }}/4 pilihan
                  </span>
                </div>
                <p
                  class="mt-1 font-arabic text-base leading-relaxed text-slate-800"
                  :class="isExpanded(row._key) ? 'line-clamp-1' : 'line-clamp-2'"
                  dir="auto"
                >
                  {{ previewText(row) }}
                </p>
              </div>
              <span
                class="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition"
                :class="isExpanded(row._key) ? 'bg-white text-emerald-700 ring-1 ring-emerald-100' : ''"
              >
                <ChevronDown
                  class="h-4 w-4 transition-transform duration-200"
                  :class="isExpanded(row._key) ? 'rotate-180' : ''"
                />
              </span>
            </div>
          </button>

          <div class="flex shrink-0 items-center gap-0.5" @click.stop>
            <button
              type="button"
              class="btn-icon !h-9 !w-9"
              title="Alih ke atas"
              :aria-label="`Alih soalan ${index + 1} ke atas`"
              :disabled="readOnly || index === 0"
              @click="moveQuestion(index, -1)"
            >
              <ArrowUp class="h-4 w-4" />
            </button>
            <button
              type="button"
              class="btn-icon !h-9 !w-9"
              title="Alih ke bawah"
              :aria-label="`Alih soalan ${index + 1} ke bawah`"
              :disabled="readOnly || index === rows.length - 1"
              @click="moveQuestion(index, 1)"
            >
              <ArrowDown class="h-4 w-4" />
            </button>
            <button
              type="button"
              class="btn-icon !h-9 !w-9 hover:!bg-rose-50 hover:!text-rose-600"
              title="Padam soalan"
              :aria-label="`Padam soalan ${index + 1}`"
              :disabled="readOnly"
              @click="removeQuestion(index)"
            >
              <Trash2 class="h-4 w-4" />
            </button>
          </div>
        </div>

        <!-- Expanded editor -->
        <div
          v-show="isExpanded(row._key)"
          :id="`q-body-${row._key}`"
          class="space-y-4 px-4 py-4 sm:px-5"
        >
          <div>
            <label :for="`q-text-${row._key}`" class="label">Teks Soalan</label>
            <textarea
              :id="`q-text-${row._key}`"
              v-model="row.q"
              data-field="q"
              class="input min-h-[84px] resize-y font-arabic text-lg leading-loose"
              dir="auto"
              maxlength="2000"
              rows="2"
              placeholder="Tulis soalan dalam Bahasa Arab..."
              :disabled="readOnly"
            ></textarea>
          </div>

          <div>
            <p class="label">
              Pilihan Jawapan
              <span class="font-normal text-slate-400">(tandakan satu jawapan betul)</span>
            </p>
            <div class="grid gap-2.5 lg:grid-cols-2">
              <div
                v-for="(opt, oi) in row.options"
                :key="oi"
                class="flex items-start gap-2.5 rounded-xl border p-2.5 transition"
                :class="
                  row.correct === oi
                    ? 'border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-400/30'
                    : 'border-slate-200 bg-white'
                "
              >
                <input
                  type="radio"
                  class="mt-2.5 h-4 w-4 shrink-0 accent-emerald-600"
                  :name="`correct-${row._key}`"
                  :checked="row.correct === oi"
                  :disabled="readOnly"
                  :aria-label="`Jawapan betul soalan ${index + 1}: Pilihan ${OPTION_LETTERS[oi]}`"
                  @change="row.correct = oi"
                />
                <div class="min-w-0 flex-1">
                  <p
                    class="text-[11px] font-bold uppercase tracking-wider"
                    :class="row.correct === oi ? 'text-emerald-700' : 'text-slate-400'"
                  >
                    Pilihan {{ OPTION_LETTERS[oi] }}
                    <span v-if="row.correct === oi">· Betul</span>
                  </p>
                  <input
                    v-model="row.options[oi]"
                    class="mt-0.5 w-full rounded-lg border border-transparent bg-transparent px-1 py-1.5 font-arabic text-base leading-relaxed text-slate-800 transition placeholder:font-sans placeholder:text-xs placeholder:text-slate-300 hover:border-slate-200 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-70"
                    type="text"
                    dir="auto"
                    maxlength="500"
                    :aria-label="`Pilihan ${OPTION_LETTERS[oi]} soalan ${index + 1}`"
                    :placeholder="`Pilihan ${OPTION_LETTERS[oi]}`"
                    :disabled="readOnly"
                  />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label :for="`q-exp-${row._key}`" class="label">
              Keterangan / Penerangan
              <span class="font-normal text-slate-400">(pilihan)</span>
            </label>
            <textarea
              :id="`q-exp-${row._key}`"
              v-model="row.explanation"
              class="input min-h-[64px] resize-y text-sm leading-relaxed"
              dir="auto"
              maxlength="2000"
              rows="2"
              placeholder="Penerangan jawapan yang dipaparkan dalam mod latihan dan laporan PDF..."
              :disabled="readOnly"
            ></textarea>
          </div>

          <div
            v-if="showErrors && problemMap.has(row._key)"
            class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
          >
            <ul class="list-disc space-y-0.5 pl-4">
              <li v-for="(problem, pi) in problemMap.get(row._key)" :key="pi">{{ problem }}</li>
            </ul>
          </div>
        </div>
      </article>
    </div>

    <!-- Validation summary -->
    <div
      v-if="showErrors && validationErrors.length"
      class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800"
      role="alert"
    >
      <p class="mb-1 font-bold">Sila betulkan ralat berikut sebelum menyimpan:</p>
      <ul class="list-disc space-y-0.5 pl-4">
        <li v-for="(error, index) in validationErrors.slice(0, 10)" :key="index">{{ error }}</li>
        <li v-if="validationErrors.length > 10">… dan {{ validationErrors.length - 10 }} lagi.</li>
      </ul>
    </div>

    <!-- Save bar -->
    <div class="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xl shadow-slate-900/5 backdrop-blur sm:px-5">
      <p
        class="flex items-center gap-2 text-xs font-medium"
        :class="locked ? 'text-amber-700' : dirty ? (errorCount ? 'text-rose-700' : 'text-amber-700') : 'text-slate-400'"
      >
        <span
          class="h-2 w-2 rounded-full"
          :class="locked ? 'bg-amber-500' : dirty ? (errorCount ? 'bg-rose-500' : 'bg-amber-500') : 'bg-emerald-500'"
        ></span>
        <template v-if="locked">Soalan dikunci — percubaan aktif</template>
        <template v-else-if="saving">Menyimpan soalan...</template>
        <template v-else-if="dirty && errorCount">{{ errorCount }} soalan perlu dilengkapkan</template>
        <template v-else-if="dirty">Perubahan soalan belum disimpan</template>
        <template v-else>Semua soalan telah disimpan</template>
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary" :disabled="!dirty || saving || locked" @click="resetQuestions">
          <RotateCcw class="h-4 w-4" />
          Set Semula
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="save-questions"
          :disabled="!dirty || saving || locked"
          @click="saveQuestions"
        >
          <template v-if="saving">
            <AppSpinner size="h-4 w-4" />
            Menyimpan...
          </template>
          <template v-else>
            <Save class="h-4 w-4" />
            Simpan Soalan
          </template>
        </button>
      </div>
    </div>

    <!-- Import modal -->
    <AppModal
      :open="showImport"
      title="Import Soalan"
      subtitle="Tampal data daripada Excel / Google Sheets (TSV) atau CSV. Lajur: Soalan, Pilihan 1–4, Jawapan (1–4), Keterangan (pilihan)."
      max-width="max-w-3xl"
      @close="closeImport"
    >
      <div class="space-y-4">
        <div class="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100">
          <p class="flex items-start gap-2">
            <ClipboardPaste class="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>
              Pemisah tab, koma atau titik bertindih diterima. Baris tajuk (jika ada) dikesan secara automatik.
              Lajur <strong class="font-semibold text-slate-600">Jawapan</strong> mesti nombor 1 hingga 4 yang
              merujuk Pilihan 1–4.
            </span>
          </p>
          <pre class="mt-2 overflow-x-auto rounded-lg bg-white px-3 py-2 font-arabic text-[13px] leading-relaxed text-slate-500 ring-1 ring-slate-200">ما هو أول ما نزل من القرآن؟	اقرأ باسم ربك	المدثر	العلق	الفاتحة	4	أول ما نزل هو سورة العلق</pre>
          <pre class="mt-1.5 overflow-x-auto rounded-lg bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-500 ring-1 ring-slate-200">soalan,pilihan_1,pilihan_2,pilihan_3,pilihan_4,jawapan,keterangan</pre>
        </div>

        <div class="flex flex-wrap items-center gap-4">
          <div class="min-w-0 flex-1">
            <label for="question-import-text" class="label">Data Soalan</label>
          </div>
          <label class="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
            <input
              v-model="importReplace"
              type="checkbox"
              class="h-4 w-4 rounded accent-emerald-600"
              :disabled="readOnly"
            />
            Ganti senarai sedia ada
          </label>
        </div>
        <textarea
          id="question-import-text"
          v-model="importText"
          class="input min-h-[180px] resize-y font-mono text-xs leading-relaxed"
          rows="8"
          spellcheck="false"
          placeholder="Tampal senarai soalan di sini..."
          :disabled="readOnly"
        ></textarea>

        <div v-if="importText.trim()" class="space-y-2.5">
          <div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-emerald-700 ring-1 ring-emerald-200">
              <Check class="h-3.5 w-3.5" />
              {{ importRows.length }} soalan sah
            </span>
            <span
              v-if="importErrors.length"
              class="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-rose-700 ring-1 ring-rose-200"
            >
              <AlertTriangle class="h-3.5 w-3.5" />
              {{ importErrors.length }} baris tidak sah
            </span>
            <span
              class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 ring-1"
              :class="
                importOverLimit
                  ? 'bg-rose-50 text-rose-700 ring-rose-200'
                  : 'bg-slate-50 text-slate-600 ring-slate-200'
              "
            >
              Jumlah selepas import: {{ importTotalAfter }} / {{ MAX_QUESTIONS }}
            </span>
          </div>

          <div
            v-if="importErrors.length"
            class="max-h-32 overflow-y-auto rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800 scrollbar-thin"
          >
            <p class="mb-1 font-bold">Baris yang diabaikan:</p>
            <ul class="space-y-0.5">
              <li v-for="(err, index) in importErrors.slice(0, 12)" :key="index">
                <span v-if="err.line">Baris {{ err.line }}:</span> {{ err.message }}
              </li>
              <li v-if="importErrors.length > 12">… dan {{ importErrors.length - 12 }} lagi.</li>
            </ul>
          </div>

          <div
            v-if="importOverLimit"
            class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800"
          >
            <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Jumlah soalan melebihi had {{ MAX_QUESTIONS }}. Kurangkan baris atau pilih "Ganti senarai sedia ada".
          </div>

          <div v-if="importRows.length" class="space-y-2">
            <div class="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/40 p-2.5 scrollbar-thin">
              <div
                v-for="(item, index) in importRows.slice(0, 50)"
                :key="index"
                class="rounded-xl border border-slate-200 bg-white px-3.5 py-3"
              >
                <div class="flex items-start gap-2">
                  <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[11px] font-extrabold text-emerald-800">
                    {{ index + 1 }}
                  </span>
                  <p class="min-w-0 flex-1 font-arabic text-base leading-relaxed text-slate-900" dir="auto">
                    {{ item.q }}
                  </p>
                </div>
                <div class="mt-2 grid gap-1 sm:grid-cols-2">
                  <div
                    v-for="(option, oi) in item.options"
                    :key="oi"
                    class="flex items-start gap-1.5 rounded-lg px-2 py-1 text-xs"
                    :class="item.correct === oi ? 'bg-emerald-50 font-semibold text-emerald-800' : 'text-slate-500'"
                  >
                    <span class="shrink-0 font-bold">{{ OPTION_LETTERS[oi] }}.</span>
                    <span class="min-w-0 font-arabic text-sm leading-relaxed" dir="auto">{{ option }}</span>
                  </div>
                </div>
                <p v-if="item.explanation" class="mt-1.5 text-[11px] leading-relaxed text-slate-400" dir="auto">
                  Keterangan: {{ item.explanation }}
                </p>
              </div>
              <p v-if="importRows.length > 50" class="px-2 py-1 text-[11px] text-slate-400">
                Menunjukkan 50 daripada {{ importRows.length }} soalan.
              </p>
            </div>
          </div>
        </div>

        <div
          v-else-if="importAttempted"
          class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Tampal sekurang-kurangnya satu baris soalan yang sah.
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn-secondary" :disabled="saving" @click="closeImport">Batal</button>
        <button type="button" class="btn-primary" :disabled="!canImport || saving" @click="applyImport">
          <Upload class="h-4 w-4" />
          Import {{ importRows.length || '' }} Soalan
        </button>
      </template>
    </AppModal>
  </div>
</template>
