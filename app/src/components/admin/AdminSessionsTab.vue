<script setup>
import { computed, reactive, ref } from 'vue';
import {
  Plus,
  Pencil,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  Archive,
  Layers,
  Shuffle,
  AlertTriangle
} from '@lucide/vue';
import AppModal from '../AppModal.vue';
import AppSpinner from '../AppSpinner.vue';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { toastError, toastInfo, toastSuccess } from '../../lib/toast';

const props = defineProps({
  token: { type: String, required: true },
  sessions: { type: Array, default: () => [] },
  session: { type: Object, default: () => ({}) },
  primarySession: { type: Object, default: () => ({}) },
  dirty: { type: Boolean, default: false }
});
const emit = defineEmits(['changed', 'auth-error']);

const busy = ref(false);
const dirtyAcknowledged = ref(false);

function confirmDiscardDirty() {
  if (!props.dirty || dirtyAcknowledged.value) return true;
  if (
    !window.confirm(
      'Terdapat perubahan yang belum disimpan dalam tab lain. Meneruskan tindakan sesi ini akan membuang perubahan tersebut. Teruskan?'
    )
  ) {
    return false;
  }
  dirtyAcknowledged.value = true;
  return true;
}

function isPrimarySession(item) {
  if (!item || !item.id) return false;
  if (props.primarySession && props.primarySession.id) {
    return String(item.id) === String(props.primarySession.id);
  }
  return item.status === 'Utama';
}

const sessionList = computed(() => {
  const list = (Array.isArray(props.sessions) ? props.sessions : []).filter((item) => item && item.id);
  // Keep the server order (active first, newest within group) but ensure the
  // active session from bootstrap always appears even before a refresh.
  const active = props.session && props.session.id ? props.session : null;
  if (active && !list.some((item) => item.id === active.id)) {
    return [
      {
        ...active,
        statusRaw: 'aktif',
        status: isPrimarySession(active) ? 'Utama' : 'Aktif',
        questionCount: active.questionCount ?? 0
      },
      ...list
    ];
  }
  return list;
});

function statusBadgeClass(status) {
  if (status === 'Arkib') return 'bg-slate-100 text-slate-600 ring-slate-200';
  if (status === 'Utama') return 'bg-emerald-100 text-emerald-800 ring-emerald-200';
  return 'bg-sky-100 text-sky-800 ring-sky-200';
}

function isArchived(item) {
  return String(item.statusRaw || item.status || 'aktif') === 'arkib' || item.status === 'Arkib';
}

function otherActiveCount(item) {
  return sessionList.value.filter((other) => other.id !== item.id && !isArchived(other)).length;
}

function archiveImpactText(item) {
  if (!item) return '';
  if (!isPrimarySession(item)) {
    return 'Sesi ini akan ditanda arkib. Sesi utama dan sesi aktif lain tidak terjejas; tiada sesi baharu dicipta. Sesi arkib tidak boleh menerima percubaan baharu.';
  }
  if (otherActiveCount(item) > 0) {
    return 'Sesi utama akan ditanda arkib dan peranan utama dipindahkan kepada sesi aktif lain. Sesi arkib tidak boleh menerima percubaan baharu.';
  }
  return 'Memandangkan ini satu-satunya sesi aktif, sesi pengganti baharu akan dicipta secara automatik dengan set soalan kosong. Sesi arkib tidak boleh menerima percubaan baharu.';
}

function onCodeClick(item) {
  if (item.accessCode) {
    toggleCode(item.id);
    return;
  }
  if (!isArchived(item)) openEdit(item);
}

/* ------------------------------- Copy code -------------------------------- */
const visibleCodes = ref({});

function toggleCode(id) {
  visibleCodes.value = { ...visibleCodes.value, [id]: !visibleCodes.value[id] };
}

async function copyCode(item) {
  const code = String(item.accessCode || '');
  if (!code) {
    toastInfo('Sesi ini tiada kod ditetapkan. Tetapkan kod dahulu.', 3600);
    return;
  }
  try {
    await navigator.clipboard.writeText(code);
    toastSuccess('Kod sesi berjaya disalin.', 2600);
  } catch {
    toastError('Salinan gagal. Kod: ' + code, 5200);
  }
}

function suggestCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const pick = (source, n) =>
    Array.from({ length: n }, () => source[Math.floor(Math.random() * source.length)]).join('');
  const stamp = new Date();
  const mm = String(stamp.getMonth() + 1).padStart(2, '0');
  const yy = String(stamp.getFullYear()).slice(2);
  return `UQ${yy}${mm}-${pick(letters, 3)}-${pick(digits, 2)}`;
}

function handleApiError(error, fallback) {
  if (error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET')) {
    emit('auth-error', error);
    return true;
  }
  toastError((error && error.message) || fallback, 5200);
  return false;
}

/* ----------------------------- Create session ----------------------------- */
const showCreate = ref(false);
const createForm = reactive({ name: '', accessCode: '' });
const createError = ref('');

function openCreate() {
  if (busy.value) return;
  dirtyAcknowledged.value = false;
  createForm.name = '';
  createForm.accessCode = suggestCode();
  createError.value = '';
  showCreate.value = true;
}

function closeCreate() {
  if (busy.value) return;
  showCreate.value = false;
}

async function submitCreate() {
  if (busy.value) return;
  if (!confirmDiscardDirty()) return;
  busy.value = true;
  createError.value = '';
  try {
    const response = await api.adminCreateSession(props.token, {
      name: createForm.name.trim(),
      accessCode: createForm.accessCode.trim()
    });
    showCreate.value = false;
    toastSuccess(
      `Sesi "${response.session?.name || 'Baharu'}" berjaya dibuat${response.accessCode ? ` dengan kod ${response.accessCode}` : ''}.`,
      5200
    );
    emit('changed');
  } catch (error) {
    if (error && error.code === 'ADMIN_AUTH') {
      handleApiError(error);
      return;
    }
    createError.value = (error && error.message) || 'Gagal membuat sesi baharu.';
  } finally {
    busy.value = false;
  }
}

/* ------------------------- Rename / set code modal ------------------------ */
const showEdit = ref(false);
const editTarget = ref(null);
const editForm = reactive({ name: '', accessCode: '' });
const editError = ref('');

function openEdit(item) {
  if (busy.value || isArchived(item)) return;
  dirtyAcknowledged.value = false;
  editTarget.value = item;
  editForm.name = String(item.name || '');
  editForm.accessCode = String(item.accessCode || '');
  editError.value = '';
  showEdit.value = true;
}

function closeEdit() {
  if (busy.value) return;
  showEdit.value = false;
  editTarget.value = null;
}

async function submitEdit() {
  if (busy.value || !editTarget.value) return;
  if (!confirmDiscardDirty()) return;
  busy.value = true;
  editError.value = '';
  try {
    const name = editForm.name.trim();
    const accessCode = editForm.accessCode.trim();
    const response = await api.adminSaveSession(props.token, {
      sessionId: editTarget.value.id,
      name,
      accessCode
    });
    showEdit.value = false;
    editTarget.value = null;
    toastSuccess(
      `Sesi "${response.session?.name || name || 'Sesi'}" dikemas kini.` +
        (accessCode ? ` Kod sesi: ${accessCode}` : ''),
      5200
    );
    emit('changed');
  } catch (error) {
    if (error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET')) {
      handleApiError(error);
      return;
    }
    editError.value = (error && error.message) || 'Gagal mengemas kini sesi.';
  } finally {
    busy.value = false;
  }
}

/* ----------------------------- Archive session ---------------------------- */
const showArchive = ref(false);
const archiveTarget = ref(null);
const archiveForce = ref(false);
const archiveError = ref('');
const archiveBusyStep = ref('');

function openArchive(item) {
  if (busy.value) return;
  dirtyAcknowledged.value = false;
  archiveTarget.value = item;
  archiveForce.value = false;
  archiveError.value = '';
  showArchive.value = true;
}

function closeArchive() {
  if (busy.value) return;
  showArchive.value = false;
  archiveTarget.value = null;
}

async function submitArchive(force) {
  if (busy.value || !archiveTarget.value) return;
  if (!confirmDiscardDirty()) return;
  busy.value = true;
  archiveError.value = '';
  archiveForce.value = !!force;
  archiveBusyStep.value = 'archive';
  try {
    const archivedName = archiveTarget.value.name || archiveTarget.value.id;
    const wasPrimary = isPrimarySession(archiveTarget.value);
    const response = await api.adminArchiveSession(props.token, {
      sessionId: archiveTarget.value.id,
      force: !!force
    });
    showArchive.value = false;
    archiveTarget.value = null;
    const archivedLabel = response.archived?.name || archivedName;
    const replacement = response.replacementSession || null;
    const promoted =
      wasPrimary &&
      !replacement &&
      response.activeSessionId &&
      response.activeSessionId !== response.archived?.id
        ? sessionList.value.find((item) => item && item.id === response.activeSessionId) || null
        : null;
    let extra = '';
    if (replacement) {
      extra = ` Sesi baharu "${replacement.name || 'Baharu'}" dimulakan dengan set soalan kosong.`;
    } else if (promoted) {
      extra = ` Peranan utama dipindahkan kepada "${promoted.name || promoted.id}".`;
    }
    toastSuccess(
      `Sesi "${archivedLabel}" diarkibkan.${extra}${
        Number(response.activeAttemptsTerminated || 0) > 0
          ? ` ${response.activeAttemptsTerminated} percubaan aktif ditamatkan tanpa markah.`
          : ''
      }`,
      extra ? 5600 : 4200
    );
    emit('changed');
  } catch (error) {
    if (error && (error.code === 'ADMIN_AUTH' || error.code === 'ADMIN_NOT_SET')) {
      handleApiError(error);
      return;
    }
    if (error && error.code === 'ACTIVE_ATTEMPTS' && !force) {
      archiveForce.value = true;
      archiveError.value = error.message || 'Masih ada percubaan aktif dalam sesi ini.';
      return;
    }
    archiveError.value = (error && error.message) || 'Gagal mengarkibkan sesi.';
  } finally {
    busy.value = false;
    archiveBusyStep.value = '';
  }
}
</script>

<template>
  <div class="space-y-5">
    <!-- Intro / create -->
    <section class="card p-5 sm:p-6">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <Layers class="h-5 w-5" />
          </span>
          <div>
            <h2 class="panel-title">Pengurusan Sesi Ujian</h2>
            <p class="panel-subtitle">
              Setiap sesi ialah kertas ujian bebas: soalan, masa dan kod akses sendiri. Pelajar log masuk
              dengan matrik + kod sesi untuk menyertai kelas yang betul.
            </p>
          </div>
        </div>
        <button type="button" class="btn-primary shrink-0" data-testid="create-session" @click="openCreate">
          <Plus class="h-4 w-4" />
          Buat Sesi Baharu
        </button>
      </div>
      <p
        v-if="primarySession && primarySession.name"
        class="mt-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-500 ring-1 ring-slate-100"
      >
        Sesi utama: <strong class="font-bold text-slate-700">{{ primarySession.name }}</strong>
        — kod lalai global (Tetapan Akses) tetap menyelesaikan pelajar ke sesi utama.
      </p>
    </section>

    <!-- Session list -->
    <section class="card overflow-hidden">
      <div class="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <h2 class="panel-title !mt-0">Senarai Sesi</h2>
        <span class="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-extrabold tabular-nums text-slate-600">
          {{ sessionList.length }} sesi
          <template v-if="sessionList.some((item) => isArchived(item))">
            · {{ sessionList.filter((item) => isArchived(item)).length }} arkib
          </template>
        </span>
      </div>
      <p v-if="!sessionList.length" class="px-5 py-8 text-center text-sm text-slate-400">
        Tiada sesi dijumpai. Muat semula data atau buat sesi baharu.
      </p>
      <ul class="divide-y divide-slate-100">
        <li
          v-for="item in sessionList"
          :key="item.id"
          class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          :class="isArchived(item) ? 'bg-slate-50/60' : ''"
        >
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <p class="truncate text-sm font-extrabold text-slate-900" :class="isArchived(item) ? 'text-slate-500' : ''">
                {{ item.name || item.id }}
              </p>
              <span class="rounded-full px-2 py-0.5 text-[10px] font-extrabold ring-1" :class="statusBadgeClass(item.status)">
                {{ item.status || 'Aktif' }}
              </span>
            </div>
            <div class="mt-1.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-200"
                :title="item.accessCode ? 'Klik untuk ' + (visibleCodes[item.id] ? 'sembunyi' : 'tunjuk') + ' kod' : 'Tiada kod — klik untuk tetapkan'"
                @click="onCodeClick(item)"
              >
                <KeyRound class="h-3 w-3 text-emerald-600" />
                <template v-if="item.accessCode">
                  {{ visibleCodes[item.id] ? item.accessCode : '•'.repeat(Math.min(item.accessCode.length, 12)) }}
                  <component :is="visibleCodes[item.id] ? EyeOff : Eye" class="h-3 w-3 text-slate-400" />
                </template>
                <template v-else>Tiada kod</template>
              </button>
              <button
                v-if="item.accessCode"
                type="button"
                class="btn-icon !h-7 !w-7"
                aria-label="Salin kod sesi"
                title="Salin kod sesi"
                @click="copyCode(item)"
              >
                <Copy class="h-3.5 w-3.5" />
              </button>
            </div>
            <p class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-400">
              <span>{{ item.questionCount ?? 0 }} soalan</span>
              <span aria-hidden="true">·</span>
              <span>{{ item.attemptCount ?? 0 }} percubaan</span>
              <span aria-hidden="true">·</span>
              <span>{{ item.submissionCount ?? 0 }} keputusan</span>
              <span aria-hidden="true">·</span>
              <span>{{ isArchived(item) ? 'Diarkib ' : 'Dibuat ' }}{{ formatDateTime(item.archivedAt || item.createdAt) }}</span>
            </p>
          </div>
          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <button
              v-if="!isArchived(item)"
              type="button"
              class="btn-secondary !px-3 !py-2 text-xs"
              @click="openEdit(item)"
            >
              <Pencil class="h-3.5 w-3.5" />
              Nama / Kod
            </button>
            <button
              v-if="!isArchived(item)"
              type="button"
              class="btn-secondary !px-3 !py-2 text-xs text-rose-600 ring-rose-100 hover:bg-rose-50"
              @click="openArchive(item)"
            >
              <Archive class="h-3.5 w-3.5" />
              Arkibkan
            </button>
          </div>
        </li>
      </ul>
    </section>

    <!-- Create modal -->
    <AppModal
      :open="showCreate"
      title="Buat Sesi Baharu"
      subtitle="Set soalan bermula kosong — tambah soalan dalam tab Soalan selepas sesi dibuat."
      @close="closeCreate"
    >
      <form id="create-session-form" novalidate @submit.prevent="submitCreate">
        <div class="space-y-4">
          <div>
            <label for="create-session-name" class="label">Nama Sesi (pilihan)</label>
            <input
              id="create-session-name"
              v-model="createForm.name"
              class="input"
              type="text"
              maxlength="80"
              placeholder="Contoh: Sesi Oktober — Kelas A"
              :disabled="busy"
            />
            <p class="mt-1.5 text-xs text-slate-400">Biarkan kosong untuk nama lalai (contoh: Sesi 2).</p>
          </div>
          <div>
            <label for="create-session-code" class="label">Kod Sesi</label>
            <div class="flex gap-2">
              <input
                id="create-session-code"
                v-model="createForm.accessCode"
                class="input font-mono uppercase"
                type="text"
                maxlength="30"
                placeholder="Contoh: UQ2610-ABC-12"
                :disabled="busy"
              />
              <button
                type="button"
                class="btn-secondary shrink-0"
                :disabled="busy"
                title="Jana kod rawak"
                @click="createForm.accessCode = suggestCode()"
              >
                <Shuffle class="h-4 w-4" />
              </button>
            </div>
            <p class="mt-1.5 text-xs text-slate-400">
              4–30 aksara, unik setiap sesi. Pelajar masukkan kod ini pada skrin log masuk.
            </p>
          </div>
          <p v-if="createError" class="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 ring-1 ring-rose-100">
            {{ createError }}
          </p>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="busy" @click="closeCreate">Batal</button>
        <button type="submit" form="create-session-form" class="btn-primary" :disabled="busy">
          <AppSpinner v-if="busy" size="h-4 w-4" />
          <Plus v-else class="h-4 w-4" />
          Buat Sesi
        </button>
      </template>
    </AppModal>

    <!-- Rename / code modal -->
    <AppModal
      v-if="editTarget"
      :open="showEdit"
      title="Nama & Kod Sesi"
      :subtitle="`Sesi: ${editTarget.name || editTarget.id}`"
      @close="closeEdit"
    >
      <form id="edit-session-form" novalidate @submit.prevent="submitEdit">
        <div class="space-y-4">
          <div>
            <label for="edit-session-name" class="label">Nama Sesi</label>
            <input
              id="edit-session-name"
              v-model="editForm.name"
              class="input"
              type="text"
              maxlength="80"
              :disabled="busy"
            />
          </div>
          <div>
            <label for="edit-session-code" class="label">Kod Sesi</label>
            <div class="flex gap-2">
              <input
                id="edit-session-code"
                v-model="editForm.accessCode"
                class="input font-mono uppercase"
                type="text"
                maxlength="30"
                placeholder="Kosongkan untuk padam kod"
                :disabled="busy"
              />
              <button
                type="button"
                class="btn-secondary shrink-0"
                :disabled="busy"
                title="Jana kod rawak"
                @click="editForm.accessCode = suggestCode()"
              >
                <Shuffle class="h-4 w-4" />
              </button>
            </div>
            <p class="mt-1.5 text-xs text-slate-400">
              4–30 aksara dan unik. Kosongkan untuk buang kod — pelajar tidak boleh log masuk dengan kod lama selepas ini.
            </p>
          </div>
          <p v-if="editError" class="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 ring-1 ring-rose-100">
            {{ editError }}
          </p>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="busy" @click="closeEdit">Batal</button>
        <button type="submit" form="edit-session-form" class="btn-primary" :disabled="busy">
          <AppSpinner v-if="busy" size="h-4 w-4" />
          <Pencil v-else class="h-4 w-4" />
          Simpan
        </button>
      </template>
    </AppModal>

    <!-- Archive modal -->
    <AppModal
      v-if="archiveTarget"
      :open="showArchive"
      :title="archiveForce ? 'Sahkan Penamatan Percubaan Aktif' : 'Arkibkan Sesi'"
      subtitle="Keputusan dan percubaan sesi ini kekal dan masih boleh dilihat dalam tab Keputusan."
      @close="closeArchive"
    >
      <div class="space-y-4">
        <div class="rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-100">
          <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Sesi akan diarkibkan</p>
          <p class="mt-1 text-base font-extrabold text-slate-900">{{ archiveTarget.name || archiveTarget.id }}</p>
          <p class="mt-1 text-xs text-slate-500">
            {{ archiveTarget.questionCount ?? 0 }} soalan · {{ archiveTarget.submissionCount ?? 0 }} keputusan
          </p>
        </div>
        <template v-if="archiveForce">
          <p class="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-100">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
            Terdapat percubaan aktif dalam sesi ini. Jika diteruskan, semua percubaan aktif akan ditamatkan
            <strong>tanpa markah</strong>.
          </p>
        </template>
        <p v-else class="text-sm leading-relaxed text-slate-500">
          {{ archiveImpactText(archiveTarget) }}
        </p>
        <p v-if="archiveError" class="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 ring-1 ring-rose-100">
          {{ archiveError }}
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="busy" @click="closeArchive">Batal</button>
        <button
          v-if="!archiveForce"
          type="button"
          class="btn-primary !bg-rose-600 hover:!bg-rose-700"
          :disabled="busy"
          @click="submitArchive(false)"
        >
          <AppSpinner v-if="busy" size="h-4 w-4" />
          <Archive v-else class="h-4 w-4" />
          Arkibkan Sesi
        </button>
        <button
          v-else
          type="button"
          class="btn-primary !bg-rose-600 hover:!bg-rose-700"
          :disabled="busy"
          @click="submitArchive(true)"
        >
          <AppSpinner v-if="busy" size="h-4 w-4" />
          <AlertTriangle v-else class="h-4 w-4" />
          Tamatkan Percubaan &amp; Arkibkan
        </button>
      </template>
    </AppModal>
  </div>
</template>
