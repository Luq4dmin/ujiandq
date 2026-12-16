<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  SlidersHorizontal,
  Settings,
  Users,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Lock
} from '@lucide/vue';
import AppLogo from '../AppLogo.vue';
import AppSpinner from '../AppSpinner.vue';
import AdminConfigTab from './AdminConfigTab.vue';
import AdminSettingsTab from './AdminSettingsTab.vue';
import AdminRosterTab from './AdminRosterTab.vue';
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

const CONFIG_FIELDS = ['kod', 'subjek', 'semester', 'max_time', 'total_min', 'mode', 'link_gdrive', 'link_sheets'];
const SETTINGS_FIELDS = ['access_code', 'code_mode', 'require_roster'];

const activeTab = ref('config');
const settingsTabRef = ref(null);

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
    link_gdrive: String(source.link_gdrive || '').trim(),
    link_sheets: String(source.link_sheets || '').trim()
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

/* ------------------------------- Saving flags ----------------------------- */
const savingConfig = ref(false);
const savingSettings = ref(false);
const savingRoster = ref(false);
const changingPassword = ref(false);
const reloading = ref(false);

const anyDirty = computed(() => configDirty.value || settingsDirty.value || rosterDirty.value);

const tabs = computed(() => [
  { key: 'config', label: 'Config', icon: SlidersHorizontal, dirty: configDirty.value },
  { key: 'settings', label: 'Tetapan Akses', icon: Settings, dirty: settingsDirty.value },
  {
    key: 'roster',
    label: 'Roster',
    icon: Users,
    dirty: rosterDirty.value,
    count: roster.value.length
  }
]);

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
  toastInfo('Perubahan config telah dibatalkan.', 2600);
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
    toastError('Roster melebihi had 1000 pelajar.');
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
    toastSuccess(`${roster.value.length} pelajar berjaya disimpan dalam Roster.`);
  } catch (error) {
    handleApiError(error, 'Gagal menyimpan roster.');
  } finally {
    savingRoster.value = false;
  }
}

function resetRoster() {
  if (savingRoster.value) return;
  setRosterFromApi(savedRoster.value);
  toastInfo('Perubahan roster telah dibatalkan.', 2600);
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
    const data = await api.adminBootstrap(props.token);
    setSavedConfig(data.config || {});
    setSavedSettings(data.settings || {});
    setRosterFromApi(data.roster || []);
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
  document.title = 'Ujian DTP — Ulum Quran';
});
</script>

<template>
  <div class="min-h-screen bg-soft-pattern">
    <header class="sticky top-0 z-30 border-b border-slate-200/70 bg-white/90 backdrop-blur">
      <div class="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <RouterLink to="/" class="shrink-0" title="Kembali ke halaman ujian">
          <AppLogo compact />
        </RouterLink>
        <span class="hidden h-8 w-px bg-slate-200 sm:block"></span>
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <ShieldCheck class="h-4 w-4" />
          </span>
          <div class="min-w-0 leading-tight">
            <p class="truncate text-sm font-extrabold text-slate-900">Panel Pentadbir</p>
            <p class="hidden text-[11px] font-medium text-slate-500 sm:block">Admin / Pensyarah</p>
          </div>
        </div>

        <div class="ml-auto flex items-center gap-2">
          <span class="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200 md:inline-flex">
            <Lock class="h-3 w-3" />
            Sesi disahkan pelayan
          </span>
          <button
            type="button"
            class="btn-secondary !px-3 !py-2 text-xs"
            :disabled="reloading"
            title="Muat semula data terkini dari pelayan"
            @click="reloadData"
          >
            <RefreshCw class="h-4 w-4" :class="reloading ? 'animate-spin' : ''" />
            <span class="hidden sm:inline">Muat Semula</span>
          </button>
          <button type="button" class="btn-secondary !px-3 !py-2 text-xs" @click="requestLogout">
            <LogOut class="h-4 w-4" />
            <span class="hidden sm:inline">Log Keluar</span>
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl px-4 pb-14 pt-6 sm:px-6 sm:pt-8">
      <div class="mb-5 flex flex-col gap-1.5">
        <p class="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700">Pentadbiran</p>
        <h1 class="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Pengurusan Ujian</h1>
        <p class="max-w-2xl text-sm leading-relaxed text-slate-500">
          Kemas kini konfigurasi ujian, kawalan akses pelajar dan roster. Setiap perubahan disimpan terus ke
          Google Sheets melalui pelayan yang disahkan.
        </p>
      </div>

      <!-- Tabs -->
      <nav
        class="mb-5 flex w-full gap-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm scrollbar-thin sm:w-fit"
        aria-label="Navigasi panel pentadbir"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="relative inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition"
          :class="
            activeTab === tab.key
              ? 'bg-emerald-700 text-white shadow-[0_10px_20px_-12px_rgba(4,120,87,0.9)]'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          "
          :aria-current="activeTab === tab.key ? 'page' : undefined"
          @click="activeTab = tab.key"
        >
          <component :is="tab.icon" class="h-4 w-4" />
          {{ tab.label }}
          <span
            v-if="tab.key === 'roster'"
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
        </button>
      </nav>

      <AdminConfigTab
        v-if="activeTab === 'config'"
        :config="config"
        :dirty="configDirty"
        :saving="savingConfig"
        @save="saveConfig"
        @reset="resetConfig"
      />

      <AdminSettingsTab
        v-else-if="activeTab === 'settings'"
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

      <AdminRosterTab
        v-else
        :rows="roster"
        :dirty="rosterDirty"
        :saving="savingRoster"
        :code-mode="savedSettings.code_mode"
        @save="saveRoster"
        @reset="resetRoster"
      />
    </main>
  </div>
</template>
