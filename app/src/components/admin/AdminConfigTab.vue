<script setup>
import { computed, ref } from 'vue';
import {
  BookOpen,
  Timer,
  RotateCcw,
  Save,
  LockKeyhole,
  BookOpenText,
  Info,
  AlertTriangle,
  ClipboardList,
  Archive,
  CalendarDays,
  Layers
} from '@lucide/vue';
import AppModal from '../AppModal.vue';
import AppSpinner from '../AppSpinner.vue';
import { api } from '../../lib/api';
import { ARAHAN_PLACEHOLDERS, resolveInstructions } from '../../lib/instructions';
import { formatDateTime } from '../../lib/format';

const props = defineProps({
  config: { type: Object, required: true },
  dirty: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  token: { type: String, default: '' },
  session: { type: Object, default: () => ({}) },
  primarySession: { type: Object, default: () => ({}) },
  sessions: { type: Array, default: () => [] },
  questionCount: { type: Number, default: 0 }
});
const emit = defineEmits(['save', 'reset', 'archived', 'auth-error', 'switch-tab']);

const modes = [
  {
    value: 'practice',
    title: 'Mod Latihan',
    description:
      'Maklum balas dan penerangan jawapan dipaparkan serta-merta selepas setiap soalan. Semakan penuh disediakan di halaman keputusan.',
    icon: BookOpenText,
    activeClass: 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/15',
    iconClass: 'bg-emerald-100 text-emerald-700'
  },
  {
    value: 'exam',
    title: 'Mod Peperiksaan',
    description:
      'Jawapan dikunci apabila bergerak ke soalan seterusnya. Kunci jawapan dan penerangan tidak dihantar ke pelayar.',
    icon: LockKeyhole,
    activeClass: 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15',
    iconClass: 'bg-amber-100 text-amber-700'
  }
];

const arahanLength = computed(() => String(props.config.arahan || '').length);
const arahanEmpty = computed(() => !String(props.config.arahan || '').trim());
const arahanPreview = computed(() =>
  resolveInstructions(props.config.arahan, {
    maxTime: props.config.max_time,
    totalMin: props.config.total_min,
    questionCount: props.questionCount
  })
);

function insertPlaceholder(token) {
  if (props.saving) return;
  const current = String(props.config.arahan || '');
  const prefix = current && !/\s$/.test(current) ? ' ' : '';
  props.config.arahan = `${current}${prefix}${token}`;
}

/* ------------------------------ Sesi semasa ------------------------------- */
const activeAttempts = computed(() => Number(props.session?.activeAttempts || 0));
const isPrimarySession = computed(() => {
  const id = String(props.session?.id || '');
  if (!id) return false;
  if (props.primarySession && props.primarySession.id) {
    return id === String(props.primarySession.id);
  }
  return props.session?.status === 'Utama';
});
const archivedSessions = computed(() =>
  props.sessions.filter(
    (item) =>
      item &&
      (String(item.statusRaw || '') === 'arkib' ||
        item.status === 'Arkib' ||
        item.status === 'arkib')
  )
);
const otherActiveSessions = computed(() =>
  props.sessions.filter(
    (item) =>
      item &&
      item.id &&
      item.id !== props.session?.id &&
      String(item.statusRaw || item.status || 'aktif') !== 'arkib' &&
      item.status !== 'Arkib' &&
      item.status !== 'arkib'
  )
);
const promotionTarget = computed(() => {
  let newest = null;
  otherActiveSessions.value.forEach((item) => {
    if (!newest || String(item.createdAt || '').localeCompare(String(newest.createdAt || '')) > 0) {
      newest = item;
    }
  });
  return newest;
});
const archivePromotesPrimary = computed(
  () => isPrimarySession.value && otherActiveSessions.value.length > 0
);
const archiveCreatesReplacement = computed(
  () => isPrimarySession.value && !archivePromotesPrimary.value
);
const archiveButtonLabel = computed(() => {
  if (isPrimarySession.value) {
    return archivePromotesPrimary.value ? 'Arkib Sesi Utama' : 'Arkib Sesi & Mula Sesi Baharu';
  }
  return 'Arkibkan Sesi';
});

/* ----------------------------- Archive modal ------------------------------ */
const showArchive = ref(false);
const archiveStep = ref('form'); // form | force
const newSessionName = ref('');
const archiveBusy = ref(false);
const archiveError = ref('');
const dirtyAcknowledged = ref(false);

function confirmDiscardDirty() {
  if (!props.dirty || dirtyAcknowledged.value) return true;
  if (
    !window.confirm(
      'Terdapat perubahan konfigurasi yang belum disimpan. Mengarkibkan sesi akan membuang perubahan tersebut. Teruskan?'
    )
  ) {
    return false;
  }
  dirtyAcknowledged.value = true;
  return true;
}

function openArchive() {
  if (archiveBusy.value) return;
  archiveStep.value = 'form';
  newSessionName.value = '';
  archiveError.value = '';
  dirtyAcknowledged.value = false;
  showArchive.value = true;
}

function closeArchive() {
  if (archiveBusy.value) return;
  showArchive.value = false;
}

function onArchiveNameInput() {
  archiveError.value = '';
}

function requestArchive() {
  if (archiveBusy.value) return;
  archiveError.value = '';
  const name = newSessionName.value.trim();
  if (name.length > 80) {
    archiveError.value = 'Nama sesi baharu terlalu panjang (maksimum 80 aksara).';
    return;
  }
  if (activeAttempts.value > 0 && archiveStep.value !== 'force') {
    archiveStep.value = 'force';
    return;
  }
  submitArchive(archiveStep.value === 'force');
}

async function submitArchive(force) {
  if (archiveBusy.value) return;
  if (!confirmDiscardDirty()) return;
  archiveBusy.value = true;
  archiveError.value = '';
  try {
    const payload = { force: !!force, sessionId: props.session?.id || '' };
    if (archiveCreatesReplacement.value) {
      // Primary with no other active session: the server creates a fresh
      // replacement with an empty question set.
      payload.newName = newSessionName.value.trim();
    }
    const response = await api.adminArchiveSession(props.token, payload);
    showArchive.value = false;
    emit('archived', response);
  } catch (error) {
    if (error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET')) {
      showArchive.value = false;
      emit('auth-error', error);
      return;
    }
    if (error && error.code === 'ACTIVE_ATTEMPTS' && !force) {
      archiveStep.value = 'force';
      archiveError.value = error.message || 'Masih ada percubaan aktif dalam sesi ini.';
      return;
    }
    archiveError.value = (error && error.message) || 'Gagal mengarkibkan sesi.';
  } finally {
    archiveBusy.value = false;
  }
}

function backToArchiveForm() {
  if (archiveBusy.value) return;
  archiveStep.value = 'form';
  archiveError.value = '';
}

function onSave() {
  emit('save');
}
</script>

<template>
  <div>
    <form class="space-y-5" novalidate @submit.prevent="onSave">
      <div class="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] xl:items-start">
        <div class="space-y-5">
          <!-- Subject identity -->
          <section class="card p-5 sm:p-6">
            <div class="flex items-start gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                <BookOpen class="h-5 w-5" />
              </span>
              <div>
                <h2 class="panel-title">Maklumat Subjek</h2>
                <p class="panel-subtitle">Dipaparkan pada skrin log masuk pelajar dan halaman keputusan.</p>
              </div>
            </div>

            <div class="mt-5 grid gap-4 sm:grid-cols-6">
              <div class="sm:col-span-2">
                <label for="cfg-kod" class="label">Kod Subjek</label>
                <input
                  id="cfg-kod"
                  v-model="config.kod"
                  class="input uppercase"
                  type="text"
                  maxlength="30"
                  placeholder="Contoh: ULQ2193"
                  :disabled="saving"
                />
              </div>
              <div class="sm:col-span-4">
                <label for="cfg-subjek" class="label">Nama Subjek</label>
                <input
                  id="cfg-subjek"
                  v-model="config.subjek"
                  class="input"
                  type="text"
                  maxlength="120"
                  placeholder="Contoh: ULUM HADITH"
                  :disabled="saving"
                />
              </div>
              <div class="sm:col-span-6">
                <label for="cfg-semester" class="label">Semester / Sesi Akademik</label>
                <input
                  id="cfg-semester"
                  v-model="config.semester"
                  class="input"
                  type="text"
                  maxlength="120"
                  placeholder="Contoh: OKTOBER 2026/MAC 2027"
                  :disabled="saving"
                />
              </div>
            </div>
          </section>

          <!-- Timing -->
          <section class="card p-5 sm:p-6">
            <div class="flex items-start gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100">
                <Timer class="h-5 w-5" />
              </span>
              <div>
                <h2 class="panel-title">Masa &amp; Mod Ujian</h2>
                <p class="panel-subtitle">Tetapan masa berkuat kuasa untuk percubaan baharu dan sambungan percubaan.</p>
              </div>
            </div>

            <div class="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label for="cfg-maxtime" class="label">Had Masa Setiap Soalan (saat)</label>
                <input
                  id="cfg-maxtime"
                  v-model.number="config.max_time"
                  class="input tabular-nums"
                  type="number"
                  min="10"
                  max="3600"
                  step="1"
                  inputmode="numeric"
                  :disabled="saving"
                />
                <p class="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Antara 10 hingga 3600 saat. Jika tamat, soalan dikira salah.
                </p>
              </div>
              <div>
                <label for="cfg-totalmin" class="label">Jumlah Masa Keseluruhan (minit)</label>
                <input
                  id="cfg-totalmin"
                  v-model.number="config.total_min"
                  class="input tabular-nums"
                  type="number"
                  min="1"
                  max="600"
                  step="1"
                  inputmode="numeric"
                  :disabled="saving"
                />
                <p class="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Antara 1 hingga 600 minit. Jawapan dihantar automatik apabila tamat.
                </p>
              </div>
            </div>

            <div
              v-if="Number(config.max_time) > 0 && Number(config.total_min) > 0"
              class="mt-4 flex items-start gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100"
            >
              <Info class="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <p>
                Pelajar mempunyai <strong class="font-semibold text-slate-700">{{ config.total_min }} minit</strong>
                untuk keseluruhan ujian, dengan had
                <strong class="font-semibold text-slate-700">{{ config.max_time }} saat</strong> bagi setiap soalan.
              </p>
            </div>

            <div class="mt-6">
              <p class="label">Mod Penilaian</p>
              <div class="grid gap-3 sm:grid-cols-2">
                <button
                  v-for="item in modes"
                  :key="item.value"
                  type="button"
                  class="flex items-start gap-3 rounded-2xl border p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-60"
                  :class="config.mode === item.value ? item.activeClass : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'"
                  :disabled="saving"
                  :aria-pressed="config.mode === item.value"
                  @click="config.mode = item.value"
                >
                  <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" :class="item.iconClass">
                    <component :is="item.icon" class="h-4 w-4" />
                  </span>
                  <span class="min-w-0">
                    <span class="flex items-center gap-2 text-sm font-bold text-slate-900">
                      {{ item.title }}
                      <span
                        v-if="config.mode === item.value"
                        class="inline-flex h-4 w-4 items-center justify-center rounded-full bg-current"
                      >
                        <span class="h-1.5 w-1.5 rounded-full bg-white"></span>
                      </span>
                    </span>
                    <span class="mt-1 block text-xs leading-relaxed text-slate-500">{{ item.description }}</span>
                  </span>
                </button>
              </div>
              <div
                v-if="config.mode === 'exam'"
                class="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
              >
                <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <p>
                  Mod peperiksaan sesuai untuk penilaian sebenar. Pelajar tidak akan melihat jawapan betul atau
                  penerangan selepas menghantar.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div class="space-y-5">
          <!-- Instructions -->
          <section class="card p-5 sm:p-6">
            <div class="flex items-start gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-100">
                <ClipboardList class="h-5 w-5" />
              </span>
              <div class="min-w-0">
                <h2 class="panel-title">Arahan Ujian</h2>
                <p class="panel-subtitle">
                  Dipaparkan pada skrin log masuk pelajar. Tulis satu arahan setiap baris; kosongkan untuk
                  menyembunyikan bahagian arahan.
                </p>
              </div>
            </div>

            <div class="mt-5">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label for="cfg-arahan" class="label !mb-0">Teks Arahan</label>
                <span class="text-[11px] font-semibold tabular-nums" :class="arahanLength > 4000 ? 'text-rose-600' : 'text-slate-400'">
                  {{ arahanLength }} / 4000
                </span>
              </div>
              <textarea
                id="cfg-arahan"
                v-model="config.arahan"
                class="input min-h-[180px] resize-y leading-relaxed"
                maxlength="4000"
                rows="7"
                spellcheck="false"
                placeholder="Contoh:&#10;Log masuk menggunakan nombor matrik dan kod sesi anda.&#10;Setiap soalan mempunyai had masa {maxTime} saat."
                :disabled="saving"
              ></textarea>

              <div class="mt-3 flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] font-semibold text-slate-400">Placeholder:</span>
                <button
                  v-for="item in ARAHAN_PLACEHOLDERS"
                  :key="item.token"
                  type="button"
                  class="rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                  :title="`Masukkan ${item.token} — ${item.label}`"
                  :disabled="saving"
                  @click="insertPlaceholder(item.token)"
                >
                  {{ item.token }}
                </button>
              </div>
              <ul class="mt-2 space-y-0.5 text-[11px] leading-relaxed text-slate-400">
                <li v-for="item in ARAHAN_PLACEHOLDERS" :key="item.token">
                  <span class="font-mono text-slate-500">{{ item.token }}</span> — {{ item.label }}
                </li>
              </ul>
            </div>

            <div class="mt-5">
              <p class="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Pratonton skrin pelajar</p>
              <div class="bg-hero-pattern relative overflow-hidden rounded-2xl p-4 text-white">
                <template v-if="arahanPreview.length">
                  <h3 class="flex items-center gap-2 text-xs font-bold text-white">
                    <ClipboardList class="h-3.5 w-3.5 text-amber-300" />
                    Arahan Ujian
                  </h3>
                  <ol class="mt-2.5 space-y-2 text-xs leading-relaxed text-emerald-50/90">
                    <li v-for="(line, index) in arahanPreview" :key="index" class="flex gap-2">
                      <span class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold text-amber-300">
                        {{ index + 1 }}
                      </span>
                      <span>{{ line }}</span>
                    </li>
                  </ol>
                </template>
                <p v-else class="text-xs leading-relaxed text-emerald-50/75">
                  Bahagian <strong class="font-semibold text-white">Arahan Ujian</strong> akan disembunyikan pada skrin
                  log masuk pelajar kerana teks arahan kosong.
                </p>
              </div>
            </div>
          </section>

          <!-- Session -->
          <section class="card p-5 sm:p-6" data-testid="session-card">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-start gap-3">
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                  <Layers class="h-5 w-5" />
                </span>
                <div>
                  <h2 class="panel-title">Sesi Ujian</h2>
                  <p class="panel-subtitle">
                    <template v-if="isPrimarySession">
                      Sesi utama menggunakan kod lalai global dan menjadi sasaran kod akses lama.
                    </template>
                    <template v-else>
                      Sesi ini ialah kertas bebas dengan kod sesi sendiri; sesi utama tidak terjejas.
                    </template>
                  </p>
                </div>
              </div>
              <span
                class="badge shrink-0"
                :class="
                  isPrimarySession
                    ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200'
                    : 'bg-sky-50 text-sky-800 ring-1 ring-sky-200'
                "
              >
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="isPrimarySession ? 'bg-emerald-500' : 'bg-sky-500'"
                ></span>
                {{ isPrimarySession ? 'Utama' : 'Aktif' }}
              </span>
            </div>

            <div class="mt-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-base font-extrabold text-slate-900">{{ session.name || 'Sesi 1' }}</p>
                  <p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span class="font-mono">{{ session.id }}</span>
                    <span v-if="session.accessCode">· Kod <span class="font-mono font-bold text-slate-600">{{ session.accessCode }}</span></span>
                    <span v-if="session.createdAt">· Dimulakan {{ formatDateTime(session.createdAt) }}</span>
                  </p>
                </div>
              </div>

              <div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div class="rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200/70">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Soalan</p>
                  <p class="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">{{ questionCount }}</p>
                </div>
                <div class="rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200/70">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pelajar</p>
                  <p class="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">{{ session.studentCount ?? '-' }}</p>
                </div>
                <div class="rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200/70">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Percubaan</p>
                  <p class="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">{{ session.attemptCount ?? 0 }}</p>
                </div>
                <div class="rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200/70">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Keputusan</p>
                  <p class="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">{{ session.submissionCount ?? 0 }}</p>
                </div>
              </div>

              <div
                v-if="activeAttempts > 0"
                class="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900"
              >
                <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <p>
                  <strong class="font-bold">{{ activeAttempts }} percubaan sedang aktif.</strong>
                  Soalan tidak boleh diubah sehingga percubaan tamat atau sesi diarkibkan.
                </p>
              </div>
            </div>

            <div class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p class="text-xs text-slate-400">
                <template v-if="archivedSessions.length">
                  {{ archivedSessions.length }} sesi diarkibkan · keputusan kekal dalam tab Keputusan.
                </template>
                <template v-else>Belum ada sesi diarkibkan.</template>
              </p>
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" class="btn-secondary" :disabled="saving" @click="emit('switch-tab', 'questions')">
                  <ClipboardList class="h-4 w-4" />
                  Urus Soalan
                </button>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:border-rose-400 hover:bg-rose-50 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55"
                  data-testid="open-archive"
                  @click="openArchive"
                >
                  <Archive class="h-4 w-4" />
                  {{ archiveButtonLabel }}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- Action bar -->
      <div class="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xl shadow-slate-900/5 backdrop-blur sm:px-5">
        <p class="flex items-center gap-2 text-xs font-medium" :class="dirty ? 'text-amber-700' : 'text-slate-400'">
          <span class="h-2 w-2 rounded-full" :class="dirty ? 'bg-amber-500' : 'bg-emerald-500'"></span>
          {{ dirty ? 'Perubahan belum disimpan' : 'Semua perubahan telah disimpan' }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn-secondary" :disabled="!dirty || saving" @click="emit('reset')">
            <RotateCcw class="h-4 w-4" />
            Set Semula
          </button>
          <button type="submit" class="btn-primary" :disabled="!dirty || saving">
            <template v-if="saving">
              <AppSpinner size="h-4 w-4" />
              Menyimpan...
            </template>
            <template v-else>
              <Save class="h-4 w-4" />
              Simpan Konfigurasi
            </template>
          </button>
        </div>
      </div>
    </form>

    <!-- Archive session modal -->
    <AppModal
      :open="showArchive"
      :title="
        archiveStep === 'force'
          ? 'Sahkan Penamatan Percubaan Aktif'
          : isPrimarySession
            ? archivePromotesPrimary
              ? 'Arkib Sesi Utama'
              : 'Arkib Sesi Utama & Mula Sesi Baharu'
            : 'Arkibkan Sesi'
      "
      :subtitle="archiveStep === 'force' ? 'Pengesahan kedua diperlukan sebelum sesi diarkibkan.' : 'Tindakan ini tidak memadam keputusan atau percubaan lama.'"
      max-width="max-w-xl"
      @close="closeArchive"
    >
      <div v-if="archiveStep === 'form'" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {{ isPrimarySession ? 'Sesi utama semasa' : 'Sesi akan diarkibkan' }}
          </p>
          <p class="mt-1 text-base font-extrabold text-slate-900">{{ session.name || 'Sesi 1' }}</p>
          <p class="mt-0.5 text-xs text-slate-500">
            <span class="font-mono">{{ session.id }}</span> ·
            {{ session.submissionCount ?? 0 }} keputusan · {{ questionCount }} soalan
          </p>
        </div>

        <div v-if="archiveCreatesReplacement">
          <label for="archive-new-name" class="label">Nama Sesi Baharu (pilihan)</label>
          <input
            id="archive-new-name"
            v-model="newSessionName"
            class="input"
            type="text"
            maxlength="80"
            placeholder="Contoh: Sesi 2 — Oktober 2026"
            :disabled="archiveBusy"
            @input="onArchiveNameInput"
          />
          <p class="mt-1.5 text-xs text-slate-400">Biarkan kosong untuk menggunakan nama lalai (contoh: Sesi 2).</p>
        </div>

        <div class="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <p class="flex items-start gap-2 font-bold">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
            Perkara yang akan berlaku:
          </p>
          <ul class="list-disc space-y-1 pl-5 marker:text-amber-500">
            <li>
              Sesi <strong class="font-bold">{{ session.name || 'Sesi 1' }}</strong> ditanda
              <strong class="font-bold">arkib</strong>. Semua keputusan dan percubaan disimpan dan masih boleh dilihat
              dalam tab Keputusan.
            </li>
            <template v-if="archivePromotesPrimary">
              <li>
                Peranan sesi utama dipindahkan kepada
                <strong class="font-bold">{{ promotionTarget?.name || 'sesi aktif lain' }}</strong>
                (kod akses lalai kini merujuk sesi tersebut).
              </li>
              <li>
                Tiada sesi baharu dicipta. Sesi aktif lain dan soalan masing-masing
                <strong class="font-bold">tidak terjejas</strong>.
              </li>
              <li>Soalan sesi ini disimpan bersama arkib dan tidak boleh disunting lagi.</li>
            </template>
            <template v-else-if="archiveCreatesReplacement">
              <li>
                Sesi utama baharu akan dicipta secara automatik dengan
                <strong class="font-bold">kod sesi unik</strong> dan set soalan kosong.
              </li>
              <li>
                Semua soalan dalam tab <strong class="font-bold">Soalan</strong> untuk sesi utama akan dikosongkan untuk
                set soalan baharu.
              </li>
              <li>Konfigurasi, Tetapan Akses dan senarai Pelajar dikekalkan untuk sesi baharu.</li>
            </template>
            <template v-else>
              <li>
                Sesi utama dan sesi aktif lain <strong class="font-bold">tidak terjejas</strong>; tiada sesi baharu
                dicipta.
              </li>
              <li>Soalan sesi ini disimpan bersama arkib dan tidak boleh disunting lagi.</li>
            </template>
            <li>Perubahan yang belum disimpan dalam tab lain akan dibuang.</li>
          </ul>
        </div>

        <div
          v-if="activeAttempts > 0"
          class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800"
        >
          <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Terdapat <strong class="font-bold">{{ activeAttempts }} percubaan aktif</strong> dalam sesi ini. Anda perlu
            mengesahkan amaran seterusnya untuk menamatkannya tanpa markah.
          </p>
        </div>
      </div>

      <div v-else class="space-y-4">
        <div class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm leading-relaxed text-rose-800">
          <AlertTriangle class="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p class="font-bold">Amaran: {{ activeAttempts }} percubaan masih aktif!</p>
            <p class="mt-1.5 text-xs leading-relaxed">
              Jika anda meneruskan, semua percubaan aktif dalam sesi ini akan
              <strong class="font-bold">ditamatkan serta-merta tanpa markah</strong> dan pelajar tersebut tidak dapat
              menghantar jawapan mereka. Keputusan yang telah dihantar sebelum ini tidak terjejas.
            </p>
          </div>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs leading-relaxed text-slate-600">
          <template v-if="archivePromotesPrimary">
            Peranan utama dipindahkan kepada
            <strong class="font-bold text-slate-900">{{ promotionTarget?.name || 'sesi aktif lain' }}</strong>.
            Sesi semasa <strong class="font-bold text-slate-900">{{ session.name || 'Sesi 1' }}</strong> akan diarkibkan.
          </template>
          <template v-else-if="archiveCreatesReplacement">
            Sesi baharu: <strong class="font-bold text-slate-900">{{ newSessionName.trim() || 'Nama lalai' }}</strong>
            <br />
            Sesi semasa <strong class="font-bold text-slate-900">{{ session.name || 'Sesi 1' }}</strong> akan diarkibkan
            dan soalan akan dikosongkan.
          </template>
          <template v-else>
            Sesi <strong class="font-bold text-slate-900">{{ session.name || 'Sesi 1' }}</strong> akan diarkibkan.
            Sesi utama tidak terjejas.
          </template>
        </div>
      </div>

      <div
        v-if="archiveError"
        class="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium leading-relaxed text-rose-700"
        role="alert"
      >
        <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
        <span>{{ archiveError }}</span>
      </div>

      <template #footer>
        <template v-if="archiveStep === 'form'">
          <button type="button" class="btn-secondary" :disabled="archiveBusy" @click="closeArchive">Batal</button>
          <button
            type="button"
            class="btn-danger"
            data-testid="archive-submit"
            :disabled="archiveBusy"
            @click="requestArchive"
          >
            <template v-if="archiveBusy">
              <AppSpinner size="h-4 w-4" />
              Mengarkibkan...
            </template>
            <template v-else>
              <Archive class="h-4 w-4" />
              Arkibkan Sesi
            </template>
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn-secondary" :disabled="archiveBusy" @click="backToArchiveForm">
            Kembali
          </button>
          <button
            type="button"
            class="btn-danger"
            data-testid="archive-force-submit"
            :disabled="archiveBusy"
            @click="submitArchive(true)"
          >
            <template v-if="archiveBusy">
              <AppSpinner size="h-4 w-4" />
              Mengarkibkan...
            </template>
            <template v-else>
              <AlertTriangle class="h-4 w-4" />
              Ya, Arkibkan &amp; Tamatkan {{ activeAttempts }} Percubaan
            </template>
          </button>
        </template>
      </template>
    </AppModal>
  </div>
</template>
