<script setup>
import { computed, nextTick, ref } from 'vue';
import {
  Search,
  UserPlus,
  Upload,
  Save,
  RotateCcw,
  Trash2,
  Users,
  UserCheck,
  UserX,
  AlertTriangle,
  ClipboardPaste,
  Info,
  X
} from '@lucide/vue';
import AppModal from '../AppModal.vue';
import AppSpinner from '../AppSpinner.vue';
import { parseRosterText, newRowKey } from '../../lib/roster';
import { toastSuccess, toastInfo } from '../../lib/toast';

const props = defineProps({
  rows: { type: Array, required: true },
  dirty: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  codeMode: { type: String, default: 'shared' }
});
const emit = defineEmits(['save', 'reset']);

const search = ref('');
const statusFilter = ref('all');

const showImport = ref(false);
const importText = ref('');
const importAttempted = ref(false);

const totalCount = computed(() => props.rows.length);
const activeCount = computed(() => props.rows.filter((row) => row.active).length);
const inactiveCount = computed(() => totalCount.value - activeCount.value);

const filteredRows = computed(() => {
  const term = search.value.trim().toLowerCase();
  return props.rows.filter((row) => {
    if (statusFilter.value === 'active' && !row.active) return false;
    if (statusFilter.value === 'inactive' && row.active) return false;
    if (!term) return true;
    return [row.matric, row.name, row.className, row.code].some((value) =>
      String(value || '').toLowerCase().includes(term)
    );
  });
});

const hasFilter = computed(() => !!search.value.trim() || statusFilter.value !== 'all');

const parsedImport = computed(() => parseRosterText(importText.value));
const existingMatrics = computed(() => new Set(props.rows.map((row) => String(row.matric || '').trim().toUpperCase()).filter(Boolean)));
const importPlan = computed(() => {
  const parsed = parsedImport.value;
  const fresh = [];
  const duplicates = [];
  parsed.rows.forEach((row) => {
    if (existingMatrics.value.has(row.matric)) duplicates.push(row);
    else fresh.push(row);
  });
  return {
    rows: fresh,
    duplicates,
    errors: parsed.errors
  };
});

const canImport = computed(
  () => importText.value.trim().length > 0 && importPlan.value.rows.length > 0
);

function clearFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function addRow() {
  if (props.saving) return;
  clearFilters();
  const row = {
    _key: newRowKey(),
    matric: '',
    name: '',
    className: '',
    code: '',
    active: true
  };
  props.rows.push(row);
  nextTick(() => {
    const selector = `[data-row-key="${row._key}"] input[data-field="matric"]`;
    const input = document.querySelector(selector);
    if (input) {
      input.scrollIntoView({ block: 'center', behavior: 'smooth' });
      input.focus();
    }
  });
}

function deleteRow(row) {
  if (props.saving) return;
  const index = props.rows.findIndex((item) => item._key === row._key);
  if (index !== -1) props.rows.splice(index, 1);
}

function openImport() {
  importText.value = '';
  importAttempted.value = false;
  showImport.value = true;
}

function closeImport() {
  if (props.saving) return;
  showImport.value = false;
}

function applyImport() {
  importAttempted.value = true;
  if (!canImport.value) return;
  const plan = importPlan.value;
  plan.rows.forEach((row) => {
    props.rows.push({ ...row, _key: newRowKey() });
  });
  clearFilters();
  showImport.value = false;
  const skipped = plan.duplicates.length + plan.errors.length;
  if (skipped > 0) {
    toastInfo(
      `${plan.rows.length} pelajar ditambah. ${skipped} baris diabaikan (berganda atau tidak sah).`,
      4600
    );
  } else {
    toastSuccess(`${plan.rows.length} pelajar ditambah ke senarai. Tekan Simpan Pelajar untuk menyimpan.`);
  }
}
</script>

<template>
  <div class="space-y-5">
    <section class="card overflow-hidden">
      <!-- Toolbar -->
      <div class="border-b border-slate-100 p-4 sm:p-5">
        <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800 ring-1 ring-emerald-100">
              <Users class="h-4 w-4" />
              {{ totalCount }} Pelajar
            </span>
            <span class="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
              <UserCheck class="h-3.5 w-3.5 text-emerald-600" />
              {{ activeCount }} aktif
            </span>
            <span class="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
              <UserX class="h-3.5 w-3.5 text-slate-400" />
              {{ inactiveCount }} tidak aktif
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="btn-secondary" :disabled="saving" @click="openImport">
              <Upload class="h-4 w-4" />
              Import
            </button>
            <button type="button" class="btn-primary" :disabled="saving" @click="addRow">
              <UserPlus class="h-4 w-4" />
              Tambah Pelajar
            </button>
          </div>
        </div>

        <div class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div class="relative flex-1">
            <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              v-model="search"
              class="input pl-10"
              type="search"
              placeholder="Cari matrik, nama, kelas atau kod akses..."
              aria-label="Cari pelajar"
            />
          </div>
          <select v-model="statusFilter" class="input sm:w-44" aria-label="Tapis status">
            <option value="all">Semua Status</option>
            <option value="active">Aktif Sahaja</option>
            <option value="inactive">Tidak Aktif Sahaja</option>
          </select>
        </div>

        <p v-if="codeMode === 'shared'" class="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-400">
          <Info class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Mod kod akses bersama aktif: lajur <strong class="font-semibold text-slate-500">Kod Akses</strong> tidak
            digunakan dan boleh dibiarkan kosong.
          </span>
        </p>
        <p v-else class="mt-3 flex items-start gap-2 text-xs leading-relaxed text-sky-700">
          <Info class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Mod kod per pelajar aktif: setiap pelajar aktif memerlukan kod akses sendiri dalam lajur
            <strong class="font-semibold">Kod Akses</strong>.
          </span>
        </p>
      </div>

      <!-- Empty state -->
      <div v-if="totalCount === 0" class="flex flex-col items-center px-6 py-14 text-center">
        <span class="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-100">
          <Users class="h-6 w-6" />
        </span>
        <h3 class="mt-4 text-base font-bold text-slate-900">Senarai pelajar masih kosong</h3>
        <p class="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
          Tambah pelajar satu per satu atau import senarai penuh daripada Excel / Google Sheets.
        </p>
        <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" class="btn-secondary" @click="openImport">
            <Upload class="h-4 w-4" />
            Import Senarai
          </button>
          <button type="button" class="btn-primary" @click="addRow">
            <UserPlus class="h-4 w-4" />
            Tambah Pelajar Pertama
          </button>
        </div>
      </div>

      <!-- No filter matches -->
      <div v-else-if="filteredRows.length === 0" class="flex flex-col items-center px-6 py-12 text-center">
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-100">
          <Search class="h-5 w-5" />
        </span>
        <h3 class="mt-3 text-sm font-bold text-slate-900">Tiada pelajar sepadan</h3>
        <p class="mt-1 text-sm text-slate-500">Cuba kata kunci lain atau kosongkan penapis.</p>
        <button type="button" class="btn-secondary mt-4" @click="clearFilters">
          <X class="h-4 w-4" />
          Kosongkan Penapis
        </button>
      </div>

      <!-- Table -->
      <div v-else class="overflow-x-auto scrollbar-thin">
        <table class="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead>
            <tr class="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th class="w-12 px-3 py-3 text-center font-bold">#</th>
              <th class="min-w-[132px] px-3 py-3 font-bold">Matrik</th>
              <th class="min-w-[200px] px-3 py-3 font-bold">Nama Pelajar</th>
              <th class="min-w-[112px] px-3 py-3 font-bold">Kelas</th>
              <th class="min-w-[132px] px-3 py-3 font-bold">Kod Akses</th>
              <th class="w-32 px-3 py-3 text-center font-bold">Status</th>
              <th class="w-14 px-3 py-3 text-center font-bold" aria-label="Padam"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr
              v-for="(row, index) in filteredRows"
              :key="row._key"
              :data-row-key="row._key"
              class="group transition-colors hover:bg-emerald-50/30"
              :class="!row.active ? 'bg-slate-50/60' : ''"
            >
              <td class="px-3 py-2 text-center text-xs font-semibold tabular-nums text-slate-400">
                {{ index + 1 }}
              </td>
              <td class="px-2 py-1.5">
                <input
                  v-model="row.matric"
                  data-field="matric"
                  class="min-h-11 w-full min-w-[112px] rounded-lg border border-transparent bg-transparent px-2.5 py-2 text-sm font-bold uppercase tracking-wide text-slate-800 transition placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-300 hover:border-slate-200 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20"
                  type="text"
                  maxlength="60"
                  placeholder="No. matrik"
                  :disabled="saving"
                />
              </td>
              <td class="px-2 py-1.5">
                <input
                  v-model="row.name"
                  data-field="name"
                  class="min-h-11 w-full min-w-[180px] rounded-lg border border-transparent bg-transparent px-2.5 py-2 text-sm text-slate-800 transition placeholder:text-slate-300 hover:border-slate-200 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20"
                  type="text"
                  maxlength="150"
                  placeholder="Nama penuh pelajar"
                  :disabled="saving"
                />
              </td>
              <td class="px-2 py-1.5">
                <input
                  v-model="row.className"
                  data-field="className"
                  class="min-h-11 w-full min-w-[96px] rounded-lg border border-transparent bg-transparent px-2.5 py-2 text-sm text-slate-800 transition placeholder:text-slate-300 hover:border-slate-200 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20"
                  type="text"
                  maxlength="80"
                  placeholder="Kelas"
                  :disabled="saving"
                />
              </td>
              <td class="px-2 py-1.5">
                <input
                  v-model="row.code"
                  data-field="code"
                  class="min-h-11 w-full min-w-[116px] rounded-lg border border-transparent bg-transparent px-2.5 py-2 font-mono text-xs text-slate-700 transition placeholder:font-sans placeholder:text-slate-300 hover:border-slate-200 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20"
                  type="text"
                  maxlength="80"
                  autocomplete="off"
                  placeholder="—"
                  :disabled="saving"
                />
              </td>
              <td class="px-3 py-2 text-center">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50"
                  :class="row.active ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100' : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-200'"
                  :title="row.active ? 'Klik untuk nyahaktifkan' : 'Klik untuk aktifkan'"
                  :aria-pressed="row.active"
                  :disabled="saving"
                  @click="row.active = !row.active"
                >
                  <span class="h-1.5 w-1.5 rounded-full" :class="row.active ? 'bg-emerald-500' : 'bg-slate-400'"></span>
                  {{ row.active ? 'Aktif' : 'Tidak Aktif' }}
                </button>
              </td>
              <td class="px-2 py-2 text-center">
                <button
                  type="button"
                  class="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                  :aria-label="`Padam ${row.name || row.matric || 'pelajar'}`"
                  title="Padam baris"
                  :disabled="saving"
                  @click="deleteRow(row)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Footer info -->
      <div
        v-if="totalCount > 0"
        class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3 text-xs text-slate-500 sm:px-5"
      >
        <span>
          Menunjukkan <strong class="font-bold text-slate-700">{{ filteredRows.length }}</strong> daripada
          {{ totalCount }} pelajar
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
    </section>

    <!-- Save bar -->
    <div class="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xl shadow-slate-900/5 backdrop-blur sm:px-5">
      <p class="flex items-center gap-2 text-xs font-medium" :class="dirty ? 'text-amber-700' : 'text-slate-400'">
        <span class="h-2 w-2 rounded-full" :class="dirty ? 'bg-amber-500' : 'bg-emerald-500'"></span>
        {{ dirty ? 'Perubahan senarai pelajar belum disimpan' : 'Senarai pelajar telah disimpan' }}
      </p>
      <div class="flex items-center gap-2">
        <button type="button" class="btn-secondary" :disabled="!dirty || saving" @click="emit('reset')">
          <RotateCcw class="h-4 w-4" />
          Set Semula
        </button>
        <button type="button" class="btn-primary" :disabled="saving" @click="emit('save')">
          <template v-if="saving">
            <AppSpinner size="h-4 w-4" />
            Menyimpan...
          </template>
          <template v-else>
            <Save class="h-4 w-4" />
            Simpan Pelajar
          </template>
        </button>
      </div>
    </div>

    <!-- Import modal -->
    <AppModal
      :open="showImport"
      title="Import Senarai Pelajar"
      subtitle="Tampal data daripada Excel atau Google Sheets. Lajur: Matrik, Nama, Kelas, Kod Akses, Aktif."
      max-width="max-w-2xl"
      @close="closeImport"
    >
      <div class="space-y-4">
        <div class="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100">
          <p class="flex items-start gap-2">
            <ClipboardPaste class="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>
              Salin baris daripada hamparan dan tampal di bawah. Pemisah tab, koma atau titik bertindih diterima.
              <strong class="font-semibold text-slate-600">Kod Akses</strong> dan
              <strong class="font-semibold text-slate-600">Aktif</strong> adalah pilihan. Baris tajuk (jika ada) akan
              dikesan secara automatik.
            </span>
          </p>
          <pre class="mt-2 overflow-x-auto rounded-lg bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-500 ring-1 ring-slate-200">ULQ230101	AHMAD BIN ALI	5A	ULQ230101
ULQ230102	SITI AMINAH	5A	ULQ230102	tidak</pre>
        </div>

        <div>
          <label for="roster-import-text" class="label">Data Pelajar</label>
          <textarea
            id="roster-import-text"
            v-model="importText"
            class="input min-h-[190px] resize-y font-mono text-xs leading-relaxed"
            rows="9"
            spellcheck="false"
            placeholder="Tampal senarai pelajar di sini..."
            :disabled="saving"
          ></textarea>
        </div>

        <div v-if="importText.trim()" class="space-y-2.5">
          <div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-emerald-700 ring-1 ring-emerald-200">
              <UserPlus class="h-3.5 w-3.5" />
              {{ importPlan.rows.length }} sedia untuk ditambah
            </span>
            <span
              v-if="importPlan.duplicates.length"
              class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-amber-800 ring-1 ring-amber-200"
            >
              <AlertTriangle class="h-3.5 w-3.5" />
              {{ importPlan.duplicates.length }} sudah wujud
            </span>
            <span
              v-if="importPlan.errors.length"
              class="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-rose-700 ring-1 ring-rose-200"
            >
              <AlertTriangle class="h-3.5 w-3.5" />
              {{ importPlan.errors.length }} baris tidak sah
            </span>
          </div>

          <div
            v-if="importPlan.errors.length"
            class="max-h-32 overflow-y-auto rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800 scrollbar-thin"
          >
            <p class="mb-1 font-bold">Baris yang diabaikan:</p>
            <ul class="space-y-0.5">
              <li v-for="(err, index) in importPlan.errors.slice(0, 12)" :key="index">
                <span v-if="err.line">Baris {{ err.line }}:</span> {{ err.message }}
              </li>
              <li v-if="importPlan.errors.length > 12">… dan {{ importPlan.errors.length - 12 }} lagi.</li>
            </ul>
          </div>

          <div
            v-if="importPlan.rows.length"
            class="max-h-40 overflow-y-auto rounded-xl border border-slate-200 scrollbar-thin"
          >
            <table class="w-full text-left text-xs">
              <thead class="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th class="px-3 py-2 font-bold">Matrik</th>
                  <th class="px-3 py-2 font-bold">Nama</th>
                  <th class="px-3 py-2 font-bold">Kelas</th>
                  <th class="px-3 py-2 font-bold">Kod</th>
                  <th class="px-3 py-2 font-bold">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr v-for="(row, index) in importPlan.rows.slice(0, 50)" :key="`${row.matric}-${index}`">
                  <td class="whitespace-nowrap px-3 py-1.5 font-bold text-slate-700">{{ row.matric }}</td>
                  <td class="px-3 py-1.5 text-slate-700">{{ row.name }}</td>
                  <td class="whitespace-nowrap px-3 py-1.5 text-slate-500">{{ row.className || '-' }}</td>
                  <td class="whitespace-nowrap px-3 py-1.5 font-mono text-slate-500">{{ row.code || '-' }}</td>
                  <td class="whitespace-nowrap px-3 py-1.5">
                    <span :class="row.active ? 'text-emerald-700' : 'text-slate-400'">
                      {{ row.active ? 'Aktif' : 'Tidak aktif' }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-if="importPlan.rows.length > 50" class="border-t border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-400">
              Menunjukkan 50 daripada {{ importPlan.rows.length }} baris.
            </p>
          </div>
        </div>

        <div
          v-else-if="importAttempted"
          class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Tampal sekurang-kurangnya satu baris pelajar yang sah.
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn-secondary" :disabled="saving" @click="closeImport">Batal</button>
        <button type="button" class="btn-primary" :disabled="!canImport || saving" @click="applyImport">
          <Upload class="h-4 w-4" />
          Import {{ importPlan.rows.length || '' }} Pelajar
        </button>
      </template>
    </AppModal>
  </div>
</template>
