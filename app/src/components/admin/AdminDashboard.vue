<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  SlidersHorizontal,
  Settings,
  Users,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Lock,
  ListChecks,
  ChartColumnBig,
  Layers,
  CalendarDays
} from '@lucide/vue';
import AppLogo from '../AppLogo.vue';
import AdminConfigTab from './AdminConfigTab.vue';
import AdminSettingsTab from './AdminSettingsTab.vue';
import AdminRosterTab from './AdminRosterTab.vue';
import AdminQuestionsTab from './AdminQuestionsTab.vue';
import AdminSessionsTab from './AdminSessionsTab.vue';
import AdminResultsTab from './AdminResultsTab.vue';
import { api } from '../../lib/api';
import {
  rosterFromApi,
  rosterSignature,
  rowToApi,
  validateRosterRows
} from '../../lib/roster';
import { toastSuccess, toastError, toastInfo } from '../../lib/toast';

const props = defineProps({
  token: { type: String, required: true },
  bootstrap: { type: Object, required: true }
});
const emit = defineEmits(['auth-error', 'token-updated', 'logout']);

const CONFIG_FIELDS = ['kod', 'subjek', 'semester', 'max_time', 'total_min', 'mode', 'arahan'];
const SETTINGS_FIELDS = ['access_code', 'code_mode', 'require_roster'];

const activeTab = ref('config');
const settingsTabRef = ref(null);
const questionsTabRef = ref(null);
const resultsTabRef = ref(null);
const questionsMounted = ref(false);
const resultsMounted = ref(false);

/* ------------------------------ Config state ------------------------------ */
const savedConfig = ref({});
const config = reactive({});

function configSnapshot(source = {}) {
  return {
    kod: String(source.kod || '').trim(),
    subjek: String(source.subjek || '').trim(),
    semester: String(source.semester || '').trim(),
    max_time: Number.isFinite(Number(source.max_time)) && String(source.max_time ?? '') !== '' ? Number(source.max_time) : source.max_time,
    total_min: Number.isFinite(Number(source.total_min)) && String(source.total_min ?? '') !== '' ? Number(source.total_min) : source.total_min,
    mode: source.mode === 'exam' ? 'exam' : 'practice',
    arahan: String(source.arahan == null ? '' : source.arahan).replace(/\r\n?/g, '\n')
  };
}

function applyConfig(source) {
  const clean = configSnapshot(source);
  CONFIG_FIELDS.forEach((field) => {
    config[field] = clean[field];
  });
}

function configSignature(source) {
  const clean = configSnapshot(source);
  return JSON.stringify(CONFIG_FIELDS.map((field) => String(clean[field] ?? '')));
}

function setSavedConfig(source) {
  const clean = configSnapshot(source);
  savedConfig.value = clean;
  applyConfig(clean);
}

const configDirty = computed(() => configSignature(config) !== configSignature(savedConfig.value));

/* ----------------------------- Settings state ----------------------------- */
const savedSettings = ref({});
const settings = reactive({ access_code: '', code_mode: 'shared', require_roster: true });

function settingsSnapshot(source = {}) {
  return {
    access_code: String(source.access_code || '').trim(),
    code_mode: source.code_mode === 'per_student' ? 'per_student' : 'shared',
    require_roster: !(source.require_roster === false || source.require_roster === 'tidak')
  };
}

function applySettings(source) {
  const clean = settingsSnapshot(source);
  SETTINGS_FIELDS.forEach((field) => {
    settings[field] = clean[field];
  });
}

const settingsSignature = computed(() =>
  JSON.stringify([
    String(settings.access_code || '').trim(),
    settings.code_mode,
    !!settings.require_roster
  ])
);
const savedSettingsSignature = computed(() =>
  JSON.stringify([
    savedSettings.value.access_code,
    savedSettings.value.code_mode,
    !!savedSettings.value.require_roster
  ])
);

function setSavedSettings(source) {
  const clean = settingsSnapshot(source);
  savedSettings.value = clean;
  applySettings(clean);
}

const settingsDirty = computed(() => settingsSignature.value !== savedSettingsSignature.value);

/* ------------------------------ Roster state ------------------------------ */
const savedRoster = ref([]);
const roster = ref([]);
const rosterBaseline = ref('[]');

function setRosterFromApi(list) {
  const apiList = (Array.isArray(list) ? list : []).map((item) => rowToApi(item));
  savedRoster.value = apiList;
  roster.value = rosterFromApi(apiList);
  rosterBaseline.value = rosterSignature(roster.value);
}

const rosterDirty = computed(() => rosterSignature(roster.value) !== rosterBaseline.value);

/* ------------------------------ Session state ----------------------------- */
const session = ref(props.bootstrap.session || {});
const sessions = ref(Array.isArray(props.bootstrap.sessions) ? props.bootstrap.sessions.slice() : []);
const primarySession = ref(
  props.bootstrap.primarySession && typeof props.bootstrap.primarySession === 'object'
    ? { ...props.bootstrap.primarySession }
    : {}
);

function setSessionState(source) {
  if (source && typeof source === 'object') {
    session.value = { ...session.value, ...source };
  }
}

function syncSessionList(activeSession, archivedSession) {
  const list = sessions.value.slice();
  if (archivedSession && archivedSession.id) {
    const idx = list.findIndex((item) => item && item.id === archivedSession.id);
    if (idx === -1) list.push(archivedSession);
    else list[idx] = { ...list[idx], ...archivedSession, status: archivedSession.status || 'arkib' };
  }
  if (activeSession && activeSession.id) {
    const idx = list.findIndex((item) => item && item.id === activeSession.id);
    const row = {
      id: activeSession.id,
      name: activeSession.name,
      status: activeSession.status || 'aktif',
      createdAt: activeSession.createdAt || '',
      archivedAt: activeSession.archivedAt || ''
    };
    if (idx === -1) list.unshift(row);
    else list[idx] = { ...list[idx], ...row };
  }
  sessions.value = list;
}

const questionCount = computed(() => Number(session.value?.questionCount || 0));
const activeSessionId = computed(() => String(session.value?.id || ''));

/* ------------------------------- Saving flags ----------------------------- */
const savingConfig = ref(false);
const savingSettings = ref(false);
const savingRoster = ref(false);
const changingPassword = ref(false);
const reloading = ref(false);
const questionsDirty = ref(false);

const anyDirty = computed(
  () => configDirty.value || settingsDirty.value || rosterDirty.value || questionsDirty.value
);

const tabs = computed(() => [
  {
    key: 'config',
    label: 'Konfigurasi',
    icon: SlidersHorizontal,
    dirty: configDirty.value,
    hint: 'Subjek, masa, arahan & sesi'
  },
  {
    key: 'sessions',
    label: 'Sesi',
    icon: CalendarDays,
    dirty: false,
    hint: 'Buat, namakan & arkibkan sesi ujian'
  },
  {
    key: 'questions',
    label: 'Soalan',
    icon: ListChecks,
    dirty: questionsDirty.value,
    count: questionCount.value,
    hint: 'Tambah, susun & import soalan'
  },
  {
    key: 'roster',
    label: 'Pelajar',
    icon: Users,
    dirty: rosterDirty.value,
    count: roster.value.length,
    hint: 'Senarai & kod akses pelajar'
  },
  {
    key: 'settings',
    label: 'Tetapan Akses',
    icon: Settings,
    dirty: settingsDirty.value,
    hint: 'Kod akses, pendaftaran & kata laluan'
  },
  {
    key: 'results',
    label: 'Keputusan',
    icon: ChartColumnBig,
    dirty: false,
    hint: 'Analisis, butiran & muat turun PDF'
  }
]);

const activeTabMeta = computed(() => tabs.value.find((tab) => tab.key === activeTab.value) || tabs.value[0]);

function activateTab(key) {
  if (key === 'questions') questionsMounted.value = true;
  if (key === 'results') {
    const firstOpen = !resultsMounted.value;
    resultsMounted.value = true;
    if (!firstOpen && activeTab.value !== 'results' && resultsTabRef.value) {
      resultsTabRef.value.reload();
    }
  }
  activeTab.value = key;
}

/* ------------------------------- Initialise ------------------------------- */
setSavedConfig(props.bootstrap.config || {});
setSavedSettings(props.bootstrap.settings || {});
setRosterFromApi(props.bootstrap.roster || []);

/* -------------------------------- Helpers --------------------------------- */
function isSessionError(error) {
  return !!error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET');
}

function handleApiError(error, fallback) {
  if (isSessionError(error)) {
    emit('auth-error', error);
    return;
  }
  toastError((error && error.message) || fallback);
}

function handleAuthError(error) {
  emit('auth-error', error);
}

/* ----------------------------- Questions events ---------------------------- */
function onQuestionsDirty(value) {
  questionsDirty.value = !!value;
}

function onQuestionsSession(next) {
  if (!next || typeof next !== 'object') return;
  setSessionState(next);
  if (next.id) {
    syncSessionList({
      id: next.id,
      name: next.name,
      status: next.status || 'aktif',
      createdAt: next.createdAt || '',
      archivedAt: next.archivedAt || ''
    });
  }
}

/* --------------------------------- Config --------------------------------- */
async function saveConfig() {
  if (savingConfig.value || !configDirty.value) return;
  savingConfig.value = true;
  try {
    const payload = configSnapshot(config);
    const response = await api.adminSaveConfig(props.token, payload);
    setSavedConfig(response.config || payload);
    toastSuccess('Konfigurasi ujian berjaya disimpan.');
  } catch (error) {
    handleApiError(error, 'Gagal menyimpan konfigurasi.');
  } finally {
    savingConfig.value = false;
  }
}

function resetConfig() {
  if (savingConfig.value) return;
  applyConfig(savedConfig.value);
  toastInfo('Perubahan konfigurasi telah dibatalkan.', 2600);
}

/* -------------------------------- Settings -------------------------------- */
async function saveSettings() {
  if (savingSettings.value || !settingsDirty.value) return;
  savingSettings.value = true;
  try {
    const payload = settingsSnapshot(settings);
    const response = await api.adminSaveSettings(props.token, payload);
    setSavedSettings(response.settings || payload);
    toastSuccess('Tetapan akses berjaya disimpan.');
  } catch (error) {
    handleApiError(error, 'Gagal menyimpan tetapan.');
  } finally {
    savingSettings.value = false;
  }
}

function resetSettings() {
  if (savingSettings.value) return;
  applySettings(savedSettings.value);
  toastInfo('Perubahan tetapan telah dibatalkan.', 2600);
}

async function changePassword({ currentPassword, newPassword }) {
  if (changingPassword.value) return;
  changingPassword.value = true;
  if (settingsTabRef.value) settingsTabRef.value.setPasswordError('');
  try {
    const response = await api.adminChangePassword(props.token, currentPassword, newPassword);
    if (response && response.token) emit('token-updated', response.token);
    if (settingsTabRef.value) settingsTabRef.value.resetPasswordForm();
    toastSuccess('Kata laluan admin berjaya ditukar. Sesi admin lain telah ditamatkan.', 5000);
  } catch (error) {
    if (isSessionError(error)) {
      emit('auth-error', error);
      return;
    }
    if (settingsTabRef.value) {
      settingsTabRef.value.setPasswordError((error && error.message) || 'Gagal menukar kata laluan.');
    } else {
      toastError((error && error.message) || 'Gagal menukar kata laluan.');
    }
  } finally {
    changingPassword.value = false;
  }
}

/* --------------------------------- Roster --------------------------------- */
async function saveRoster() {
  if (savingRoster.value) return;
  if (roster.value.length > 1000) {
    toastError('Senarai pelajar melebihi had 1000 pelajar.');
    return;
  }
  const errors = validateRosterRows(roster.value);
  if (errors.length) {
    toastError(
      errors.length > 1 ? `${errors[0]} (+${errors.length - 1} ralat lain)` : errors[0],
      5500
    );
    return;
  }
  savingRoster.value = true;
  try {
    const payload = roster.value.map((row) => rowToApi(row));
    const response = await api.adminSaveRoster(props.token, payload);
    setRosterFromApi(response.roster || payload);
    setSessionState({ studentCount: roster.value.length });
    toastSuccess(`${roster.value.length} pelajar berjaya disimpan dalam senarai pelajar.`);
  } catch (error) {
    handleApiError(error, 'Gagal menyimpan senarai pelajar.');
  } finally {
    savingRoster.value = false;
  }
}

function resetRoster() {
  if (savingRoster.value) return;
  setRosterFromApi(savedRoster.value);
  toastInfo('Perubahan senarai pelajar telah dibatalkan.', 2600);
}

/* ------------------------------ Archive session ---------------------------- */
async function refreshBootstrapData() {
  const data = await api.adminBootstrap(props.token);
  setSavedConfig(data.config || {});
  setSavedSettings(data.settings || {});
  setRosterFromApi(data.roster || []);
  setSessionState(data.session || {});
  sessions.value = Array.isArray(data.sessions) ? data.sessions.slice() : sessions.value;
  if (data.primarySession && typeof data.primarySession === 'object') {
    primarySession.value = { ...data.primarySession };
  }
  if (questionsTabRef.value) await questionsTabRef.value.reload();
  questionsDirty.value = false;
}

// Session created / renamed / archived in the Sesi tab. Sessions carry their
// own config, so refresh the bootstrap quietly (no toast — the Sesi tab toasts).
async function onSessionsChanged() {
  if (
    anyDirty.value &&
    !window.confirm('Terdapat perubahan yang belum disimpan. Menyegarkan data sesi akan membuangnya. Teruskan?')
  ) {
    return;
  }
  try {
    await refreshBootstrapData();
  } catch (error) {
    handleApiError(error, 'Gagal menyegarkan data sesi.');
  }
}

async function onArchived(response) {
  const archived = response && response.archived;
  const next = response && response.session;
  if (archived) syncSessionList(archived);
  if (next) {
    session.value = { ...next };
    syncSessionList(next);
  }
  toastSuccess(
    `Sesi "${archived?.name || 'Semasa'}" diarkibkan. Sesi baharu "${next?.name || 'Baharu'}" dimulakan dengan set soalan kosong.`,
    5200
  );
  if (Number(response?.activeAttemptsTerminated || 0) > 0) {
    toastInfo(
      `${response.activeAttemptsTerminated} percubaan aktif ditamatkan tanpa markah semasa sesi diarkibkan.`,
      6000
    );
  }
  try {
    await refreshBootstrapData();
  } catch (error) {
    if (isSessionError(error)) {
      emit('auth-error', error);
      return;
    }
    // Archive succeeded; keep the locally updated session state if the refresh fails.
    questionsDirty.value = false;
    if (questionsTabRef.value) await questionsTabRef.value.reload();
  }
}

/* --------------------------------- Reload --------------------------------- */
async function reloadData() {
  if (reloading.value) return;
  if (
    anyDirty.value &&
    !window.confirm('Terdapat perubahan yang belum disimpan. Muat semula akan membuang perubahan tersebut. Teruskan?')
  ) {
    return;
  }
  reloading.value = true;
  try {
    await refreshBootstrapData();
    toastSuccess('Data terkini berjaya dimuat semula.', 3000);
  } catch (error) {
    handleApiError(error, 'Gagal memuat semula data.');
  } finally {
    reloading.value = false;
  }
}

function requestLogout() {
  if (
    anyDirty.value &&
    !window.confirm('Terdapat perubahan yang belum disimpan. Log keluar akan membuang perubahan tersebut. Teruskan?')
  ) {
    return;
  }
  emit('logout');
}

/* ------------------------------ Before unload ----------------------------- */
function onBeforeUnload(event) {
  if (!anyDirty.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload);
});

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload);
  document.title = 'UjianDQ — Ulum Quran';
});
</script>

<template>
  <div class="min-h-screen bg-soft-pattern lg:pl-[248px]">
    <!-- Desktop sidebar -->
    <aside
      class="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-slate-200/80 bg-white/95 backdrop-blur lg:flex"
      aria-label="Navigasi panel pentadbir"
    >
      <div class="border-b border-slate-100 px-5 py-5">
        <RouterLink to="/" class="inline-flex" title="Kembali ke halaman ujian">
          <AppLogo />
        </RouterLink>
        <div class="mt-4 flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-100">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <ShieldCheck class="h-4 w-4" />
          </span>
          <div class="min-w-0 leading-tight">
            <p class="truncate text-sm font-extrabold text-slate-900">Panel Pentadbir</p>
            <p class="truncate text-[11px] font-medium text-slate-500">Admin / Pensyarah</p>
          </div>
        </div>
      </div>

      <!-- Active session -->
      <div class="px-4 pt-4">
        <div class="rounded-2xl border border-emerald-100 bg-emerald-50/70 px-3.5 py-3">
          <p class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">
            <Layers class="h-3 w-3" />
            Sesi Aktif
          </p>
          <p class="mt-1 truncate text-sm font-extrabold text-emerald-950" data-testid="sidebar-session-name">
            {{ session.name || 'Sesi 1' }}
          </p>
          <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-emerald-800/80">
            <span>{{ questionCount }} soalan</span>
            <span aria-hidden="true">·</span>
            <span>{{ session.submissionCount ?? 0 }} keputusan</span>
          </p>
          <p
            v-if="Number(session.activeAttempts || 0) > 0"
            class="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800"
          >
            {{ session.activeAttempts }} percubaan aktif
          </p>
        </div>
      </div>

      <!-- Nav -->
      <nav class="mt-4 flex-1 space-y-1 overflow-y-auto px-3 pb-4 scrollbar-thin">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition"
          :class="
            activeTab === tab.key
              ? 'bg-emerald-700 text-white shadow-[0_10px_20px_-12px_rgba(4,120,87,0.9)]'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          "
          :aria-current="activeTab === tab.key ? 'page' : undefined"
          :data-tab="tab.key"
          @click="activateTab(tab.key)"
        >
          <component
            :is="tab.icon"
            class="h-4 w-4 shrink-0"
            :class="activeTab === tab.key ? 'text-emerald-100' : 'text-slate-400 group-hover:text-slate-600'"
          />
          <span class="min-w-0 flex-1 leading-tight">
            <span class="flex items-center gap-2">
              {{ tab.label }}
              <span
                v-if="tab.count !== undefined"
                class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
                :class="activeTab === tab.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'"
              >
                {{ tab.count }}
              </span>
              <span
                v-if="tab.dirty"
                class="h-1.5 w-1.5 rounded-full"
                :class="activeTab === tab.key ? 'bg-amber-300' : 'bg-amber-500'"
                title="Perubahan belum disimpan"
              ></span>
            </span>
            <span
              class="mt-0.5 block truncate text-[11px] font-medium"
              :class="activeTab === tab.key ? 'text-emerald-100/80' : 'text-slate-400'"
            >
              {{ tab.hint }}
            </span>
          </span>
        </button>
      </nav>

      <!-- Sidebar footer actions -->
      <div class="space-y-3 border-t border-slate-100 p-4">
        <span class="flex items-center justify-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200">
          <Lock class="h-3 w-3" />
          Sesi disahkan pelayan
        </span>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="btn-secondary !px-3 text-xs"
            :disabled="reloading"
            title="Muat semula data terkini dari pelayan"
            @click="reloadData"
          >
            <RefreshCw class="h-4 w-4" :class="reloading ? 'animate-spin' : ''" />
            Muat
          </button>
          <button type="button" class="btn-secondary !px-3 text-xs" @click="requestLogout">
            <LogOut class="h-4 w-4" />
            Keluar
          </button>
        </div>
      </div>
    </aside>

    <!-- Mobile header -->
    <header class="sticky top-0 z-30 border-b border-slate-200/70 bg-white/95 backdrop-blur lg:hidden">
      <div class="flex items-center gap-3 px-4 pb-2.5 pt-3">
        <RouterLink to="/" class="shrink-0" title="Kembali ke halaman ujian">
          <AppLogo compact />
        </RouterLink>
        <div class="min-w-0 flex-1 leading-tight">
          <p class="truncate text-sm font-extrabold text-slate-900">Panel Pentadbir</p>
          <p class="truncate text-[11px] font-medium text-slate-500">
            {{ session.name || 'Sesi 1' }} · {{ questionCount }} soalan
          </p>
        </div>
        <button
          type="button"
          class="btn-icon"
          :disabled="reloading"
          aria-label="Muat semula data"
          title="Muat semula data terkini dari pelayan"
          @click="reloadData"
        >
          <RefreshCw class="h-4 w-4" :class="reloading ? 'animate-spin' : ''" />
        </button>
        <button type="button" class="btn-icon" aria-label="Log keluar" title="Log keluar" @click="requestLogout">
          <LogOut class="h-4 w-4" />
        </button>
      </div>
      <nav
        class="flex w-full gap-1 overflow-x-auto px-3 pb-2.5 scrollbar-thin"
        aria-label="Navigasi panel pentadbir (mudah alih)"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold transition"
          :class="
            activeTab === tab.key
              ? 'bg-emerald-700 text-white shadow-[0_10px_20px_-12px_rgba(4,120,87,0.9)]'
              : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          "
          :aria-current="activeTab === tab.key ? 'page' : undefined"
          :data-tab="tab.key"
          @click="activateTab(tab.key)"
        >
          <component :is="tab.icon" class="h-4 w-4" />
          {{ tab.label }}
          <span
            v-if="tab.key === 'questions' || tab.key === 'roster'"
            class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
            :class="activeTab === tab.key ? 'bg-white/20 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'"
          >
            {{ tab.count }}
          </span>
          <span
            v-if="tab.dirty"
            class="h-1.5 w-1.5 rounded-full"
            :class="activeTab === tab.key ? 'bg-amber-300' : 'bg-amber-500'"
            title="Perubahan belum disimpan"
          ></span>
        </button>
      </nav>
    </header>

    <!-- Main content -->
    <main class="mx-auto w-full max-w-[1400px] px-4 pb-16 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
      <div class="mb-5 flex flex-col gap-1.5 sm:mb-6">
        <p class="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700">
          Pentadbiran · {{ activeTabMeta.label }}
        </p>
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">
            Pengurusan Ujian
          </h1>
          <span class="badge bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
            <Layers class="h-3 w-3" />
            {{ session.name || 'Sesi 1' }}
          </span>
        </div>
        <p class="max-w-3xl text-sm leading-relaxed text-slate-500">
          Urus konfigurasi ujian, soalan, senarai pelajar, kawalan akses dan keputusan mengikut sesi. Setiap
          perubahan disimpan terus ke Google Sheets melalui pelayan yang disahkan.
        </p>
      </div>

      <AdminConfigTab
        v-if="activeTab === 'config'"
        :config="config"
        :dirty="configDirty"
        :saving="savingConfig"
        :token="token"
        :session="session"
        :sessions="sessions"
        :question-count="questionCount"
        @save="saveConfig"
        @reset="resetConfig"
        @archived="onArchived"
        @auth-error="handleAuthError"
        @switch-tab="activateTab"
      />

      <AdminSessionsTab
        v-if="activeTab === 'sessions'"
        :token="token"
        :sessions="sessions"
        :session="session"
        :primary-session="primarySession"
        @changed="onSessionsChanged"
        @auth-error="handleAuthError"
      />

      <AdminQuestionsTab
        v-if="questionsMounted"
        v-show="activeTab === 'questions'"
        ref="questionsTabRef"
        :token="token"
        :sessions="sessions"
        :active-session-id="activeSessionId"
        @dirty-change="onQuestionsDirty"
        @session-info="onQuestionsSession"
        @auth-error="handleAuthError"
      />

      <AdminRosterTab
        v-if="activeTab === 'roster'"
        :rows="roster"
        :dirty="rosterDirty"
        :saving="savingRoster"
        :code-mode="savedSettings.code_mode"
        @save="saveRoster"
        @reset="resetRoster"
      />

      <AdminSettingsTab
        v-if="activeTab === 'settings'"
        ref="settingsTabRef"
        :settings="settings"
        :dirty="settingsDirty"
        :saving="savingSettings"
        :password-saving="changingPassword"
        :password-set="bootstrap.passwordSet !== false"
        @save="saveSettings"
        @reset="resetSettings"
        @change-password="changePassword"
      />

      <AdminResultsTab
        v-if="resultsMounted"
        v-show="activeTab === 'results'"
        :key="activeSessionId"
        ref="resultsTabRef"
        :token="token"
        :sessions="sessions"
        :active-session-id="activeSessionId"
        @auth-error="handleAuthError"
      />
    </main>
  </div>
</template>
