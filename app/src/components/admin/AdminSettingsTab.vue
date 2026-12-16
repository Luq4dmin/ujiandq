<script setup>
import { reactive, ref } from 'vue';
import {
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  Users,
  UserCheck,
  Save,
  RotateCcw,
  ShieldCheck,
  Lock,
  AlertTriangle,
  Sparkles
} from '@lucide/vue';
import AppSpinner from '../AppSpinner.vue';
import { toastError, toastSuccess, toastInfo } from '../../lib/toast';

const props = defineProps({
  settings: { type: Object, required: true },
  dirty: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  passwordSaving: { type: Boolean, default: false },
  passwordSet: { type: Boolean, default: true }
});
const emit = defineEmits(['save', 'reset', 'change-password']);

const ACCESS_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const showCode = ref(false);
const showCurrent = ref(false);
const showNext = ref(false);
const passwordForm = reactive({ current: '', next: '', confirm: '' });
const passwordError = ref('');

const modes = [
  {
    value: 'shared',
    title: 'Kod Akses Bersama',
    description:
      'Satu kod untuk seluruh kelas. Pelajar log masuk dengan nombor matrik dan kod ini. Paling mudah untuk pengurusan kelas.',
    icon: Users,
    activeClass: 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/15',
    iconClass: 'bg-emerald-100 text-emerald-700'
  },
  {
    value: 'per_student',
    title: 'Kod Per Pelajar',
    description:
      'Setiap pelajar mempunyai kod akses sendiri dalam lajur Kod Akses senarai pelajar. Sesuai untuk kawalan akses yang lebih ketat.',
    icon: UserCheck,
    activeClass: 'border-sky-500 bg-sky-50/70 ring-2 ring-sky-500/15',
    iconClass: 'bg-sky-100 text-sky-700'
  }
];

function generateCode() {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = '';
  for (let i = 0; i < bytes.length; i += 1) {
    code += ACCESS_CHARS[bytes[i] % ACCESS_CHARS.length];
  }
  props.settings.access_code = code;
  showCode.value = true;
  toastInfo('Kod akses baharu dijana. Tekan Simpan Tetapan untuk menetapkannya.', 3600);
}

async function copyCode() {
  const value = String(props.settings.access_code || '').trim();
  if (!value) {
    toastError('Tiada kod akses untuk disalin.');
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    toastSuccess('Kod akses disalin ke papan klip.');
  } catch {
    toastError('Pelayar tidak membenarkan salinan automatik. Sila salin secara manual.');
  }
}

function submitPassword() {
  passwordError.value = '';
  const current = passwordForm.current;
  const next = passwordForm.next;
  if (!current) {
    passwordError.value = 'Sila masukkan kata laluan semasa.';
    return;
  }
  if (next.length < 8) {
    passwordError.value = 'Kata laluan baharu mesti sekurang-kurangnya 8 aksara.';
    return;
  }
  if (next.length > 200) {
    passwordError.value = 'Kata laluan baharu terlalu panjang.';
    return;
  }
  if (next !== passwordForm.confirm) {
    passwordError.value = 'Pengesahan kata laluan baharu tidak sepadan.';
    return;
  }
  if (next === current) {
    passwordError.value = 'Kata laluan baharu mesti berbeza daripada kata laluan semasa.';
    return;
  }
  emit('change-password', { currentPassword: current, newPassword: next });
}

function resetPasswordForm() {
  passwordForm.current = '';
  passwordForm.next = '';
  passwordForm.confirm = '';
  passwordError.value = '';
}

function setPasswordError(message) {
  passwordError.value = message || '';
}

defineExpose({ resetPasswordForm, setPasswordError });
</script>

<template>
  <div class="space-y-5">
    <form novalidate @submit.prevent="emit('save')">
      <!-- Access control -->
      <section class="card p-5 sm:p-6">
        <div class="flex items-start gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
            <KeyRound class="h-5 w-5" />
          </span>
          <div>
            <h2 class="panel-title">Kawalan Akses Pelajar</h2>
            <p class="panel-subtitle">Tetapan ini disimpan dalam tab Settings (tersembunyi) dan hanya dibaca oleh pelayan.</p>
          </div>
        </div>

        <div class="mt-5">
          <p class="label">Mod Kod Akses</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <button
              v-for="item in modes"
              :key="item.value"
              type="button"
              class="flex items-start gap-3 rounded-2xl border p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-60"
              :class="settings.code_mode === item.value ? item.activeClass : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'"
              :disabled="saving"
              :aria-pressed="settings.code_mode === item.value"
              @click="settings.code_mode = item.value"
            >
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" :class="item.iconClass">
                <component :is="item.icon" class="h-4 w-4" />
              </span>
              <span class="min-w-0">
                <span class="flex items-center gap-2 text-sm font-bold text-slate-900">
                  {{ item.title }}
                  <span
                    v-if="settings.code_mode === item.value"
                    class="inline-flex h-4 w-4 items-center justify-center rounded-full bg-current"
                  >
                    <span class="h-1.5 w-1.5 rounded-full bg-white"></span>
                  </span>
                </span>
                <span class="mt-1 block text-xs leading-relaxed text-slate-500">{{ item.description }}</span>
              </span>
            </button>
          </div>
        </div>

        <div class="mt-5">
          <label for="set-access-code" class="label">
            Kod Akses Bersama
            <span v-if="settings.code_mode === 'per_student'" class="font-normal text-slate-400">(tidak digunakan dalam mod per pelajar)</span>
          </label>
          <div class="flex flex-col gap-2 sm:flex-row">
            <div class="relative flex-1">
              <input
                id="set-access-code"
                v-model="settings.access_code"
                class="input pr-11 font-mono tracking-wide"
                :type="showCode ? 'text' : 'password'"
                maxlength="100"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="Contoh: KELAS2026"
                :disabled="saving"
              />
              <button
                type="button"
                class="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                :aria-label="showCode ? 'Sembunyikan kod' : 'Tunjukkan kod'"
                :disabled="saving"
                @click="showCode = !showCode"
              >
                <component :is="showCode ? EyeOff : Eye" class="h-4 w-4" />
              </button>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" class="btn-secondary whitespace-nowrap" :disabled="saving" @click="generateCode">
                <Sparkles class="h-4 w-4" />
                Jana Kod
              </button>
              <button type="button" class="btn-secondary whitespace-nowrap" :disabled="saving" @click="copyCode">
                <Copy class="h-4 w-4" />
                Salin
              </button>
            </div>
          </div>
          <p class="mt-1.5 text-xs text-slate-400">
            {{
              settings.code_mode === 'per_student'
                ? 'Dalam mod per pelajar, kod akses diambil daripada lajur Kod Akses setiap baris senarai pelajar.'
                : 'Minimum 4 aksara. Kongsikan kod ini kepada pelajar bersama arahan log masuk.'
            }}
          </p>
        </div>

        <div class="mt-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-3">
            <span class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200">
              <Users class="h-4 w-4" />
            </span>
            <div>
              <p class="text-sm font-bold text-slate-900">Wajibkan Matrik dalam Senarai Pelajar</p>
              <p class="mt-0.5 max-w-xl text-xs leading-relaxed text-slate-500">
                Hanya pelajar yang berdaftar dan aktif dalam senarai pelajar dibenarkan masuk. Jika dimatikan, matrik yang tidak
                berdaftar boleh mendaftar sendiri tanpa nama dan kelas rasmi.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="settings.require_roster"
            :aria-label="settings.require_roster ? 'Matrik wajib dalam senarai pelajar: ya' : 'Matrik wajib dalam senarai pelajar: tidak'"
            class="relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-50"
            :class="settings.require_roster ? 'bg-emerald-600' : 'bg-slate-300'"
            :disabled="saving"
            @click="settings.require_roster = !settings.require_roster"
          >
            <span
              class="inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform"
              :class="settings.require_roster ? 'translate-x-7' : 'translate-x-1'"
            ></span>
          </button>
        </div>

        <div
          v-if="!settings.require_roster"
          class="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
        >
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Mod pendaftaran sendiri aktif. Pelajar di luar senarai pelajar boleh masuk dengan mana-mana matrik yang belum
            digunakan. Tidak disyorkan semasa peperiksaan sebenar.
          </p>
        </div>
      </section>

      <!-- Save bar -->
      <div class="sticky bottom-3 z-20 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xl shadow-slate-900/5 backdrop-blur sm:px-5">
        <p class="flex items-center gap-2 text-xs font-medium" :class="dirty ? 'text-amber-700' : 'text-slate-400'">
          <span class="h-2 w-2 rounded-full" :class="dirty ? 'bg-amber-500' : 'bg-emerald-500'"></span>
          {{ dirty ? 'Perubahan tetapan belum disimpan' : 'Tetapan telah disimpan' }}
        </p>
        <div class="flex items-center gap-2">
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
              Simpan Tetapan
            </template>
          </button>
        </div>
      </div>
    </form>

    <!-- Admin password -->
    <section class="card overflow-hidden">
      <div class="border-b border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6">
        <div class="flex items-start gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700 ring-1 ring-rose-100">
            <ShieldCheck class="h-5 w-5" />
          </span>
          <div>
            <h2 class="panel-title flex flex-wrap items-center gap-2">
              Tukar Kata Laluan Admin
              <span
                v-if="!passwordSet"
                class="badge bg-rose-50 text-rose-700 ring-1 ring-rose-200"
              >
                <AlertTriangle class="h-3 w-3" />
                Belum ditetapkan di pelayan
              </span>
            </h2>
            <p class="panel-subtitle">
              Menukar kata laluan akan menamatkan sesi admin pada semua peranti lain. Peranti ini kekal log masuk.
            </p>
          </div>
        </div>
      </div>

      <form class="space-y-4 p-5 sm:p-6" novalidate @submit.prevent="submitPassword">
        <div v-if="!passwordSet" class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800">
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Script Property <code class="rounded bg-white/70 px-1 py-0.5 font-mono text-[11px]">ADMIN_PASSWORD</code> belum
            ditetapkan. Tetapkan di Apps Script → Project Settings → Script Properties, kemudian muat semula panel.
          </p>
        </div>

        <div class="grid gap-4 sm:grid-cols-3">
          <div>
            <label for="pw-current" class="label">Kata Laluan Semasa</label>
            <div class="relative">
              <input
                id="pw-current"
                v-model="passwordForm.current"
                class="input pr-10"
                :type="showCurrent ? 'text' : 'password'"
                autocomplete="current-password"
                :disabled="passwordSaving"
              />
              <button
                type="button"
                class="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                :aria-label="showCurrent ? 'Sembunyikan' : 'Tunjukkan'"
                @click="showCurrent = !showCurrent"
              >
                <component :is="showCurrent ? EyeOff : Eye" class="h-4 w-4" />
              </button>
            </div>
          </div>
          <div>
            <label for="pw-next" class="label">Kata Laluan Baharu</label>
            <div class="relative">
              <input
                id="pw-next"
                v-model="passwordForm.next"
                class="input pr-10"
                :type="showNext ? 'text' : 'password'"
                autocomplete="new-password"
                placeholder="Minimum 8 aksara"
                :disabled="passwordSaving"
              />
              <button
                type="button"
                class="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                :aria-label="showNext ? 'Sembunyikan' : 'Tunjukkan'"
                @click="showNext = !showNext"
              >
                <component :is="showNext ? EyeOff : Eye" class="h-4 w-4" />
              </button>
            </div>
          </div>
          <div>
            <label for="pw-confirm" class="label">Sahkan Kata Laluan Baharu</label>
            <input
              id="pw-confirm"
              v-model="passwordForm.confirm"
              class="input"
              :type="showNext ? 'text' : 'password'"
              autocomplete="new-password"
              placeholder="Ulang kata laluan baharu"
              :disabled="passwordSaving"
            />
          </div>
        </div>

        <Transition name="fade">
          <div
            v-if="passwordError"
            class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            role="alert"
          >
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
            <span class="font-medium leading-snug">{{ passwordError }}</span>
          </div>
        </Transition>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="flex items-center gap-1.5 text-xs text-slate-400">
            <Lock class="h-3.5 w-3.5" />
            Disimpan sebagai Script Property <span class="font-mono">ADMIN_PASSWORD</span>.
          </p>
          <button type="submit" class="btn-secondary" :disabled="passwordSaving">
            <template v-if="passwordSaving">
              <AppSpinner size="h-4 w-4" />
              Menukar...
            </template>
            <template v-else>
              <ShieldCheck class="h-4 w-4" />
              Tukar Kata Laluan
            </template>
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
