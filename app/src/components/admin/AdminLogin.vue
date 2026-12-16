<script setup>
import { computed, ref } from 'vue';
import {
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  LockKeyhole
} from '@lucide/vue';
import AppLogo from '../AppLogo.vue';
import AppSpinner from '../AppSpinner.vue';

const props = defineProps({
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
});
const emit = defineEmits(['login']);

const password = ref('');
const showPassword = ref(false);
const localError = ref('');

const errorMessage = computed(() => localError.value || props.error);

function submit() {
  localError.value = '';
  const value = password.value;
  if (!value) {
    localError.value = 'Sila masukkan kata laluan admin.';
    return;
  }
  emit('login', value);
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-soft-pattern">
    <header class="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
      <AppLogo />
      <RouterLink
        to="/"
        class="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm backdrop-blur transition hover:border-emerald-300 hover:text-emerald-800"
      >
        <ArrowLeft class="h-4 w-4" />
        Kembali ke Ujian
      </RouterLink>
    </header>

    <main class="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-6 sm:px-6">
      <div class="card w-full max-w-md p-6 sm:p-8">
        <span class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
          <LockKeyhole class="h-5 w-5" />
        </span>

        <div class="mt-4 flex items-center gap-2">
          <h1 class="text-2xl font-extrabold tracking-tight text-slate-900">Panel Pentadbir</h1>
          <span class="badge bg-amber-50 text-amber-800 ring-1 ring-amber-200">Admin / Pensyarah</span>
        </div>
        <p class="mt-2 text-sm leading-relaxed text-slate-500">
          Log masuk untuk mengurus konfigurasi ujian, soalan, tetapan akses, pelajar dan keputusan.
        </p>

        <form class="mt-6 space-y-4" novalidate @submit.prevent="submit">
          <div>
            <label for="admin-password" class="label">Kata Laluan Admin</label>
            <div class="relative">
              <KeyRound class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="admin-password"
                v-model="password"
                class="input pl-10 pr-11"
                :type="showPassword ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="Masukkan kata laluan admin"
                :disabled="loading"
              />
              <button
                type="button"
                class="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                :aria-label="showPassword ? 'Sembunyikan kata laluan' : 'Tunjukkan kata laluan'"
                :disabled="loading"
                @click="showPassword = !showPassword"
              >
                <component :is="showPassword ? EyeOff : Eye" class="h-4 w-4" />
              </button>
            </div>
          </div>

          <Transition name="fade">
            <div
              v-if="errorMessage"
              class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
              role="alert"
            >
              <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
              <span class="font-medium leading-snug">{{ errorMessage }}</span>
            </div>
          </Transition>

          <button type="submit" class="btn-primary h-12 w-full text-[15px]" :disabled="loading">
            <template v-if="loading">
              <AppSpinner size="h-4 w-4" />
              Mengesahkan...
            </template>
            <template v-else>
              Log Masuk
              <ArrowRight class="h-4 w-4" />
            </template>
          </button>
        </form>

        <div class="mt-6 flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100">
          <ShieldCheck class="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <p>
            Semua tindakan pentadbir disahkan oleh pelayan melalui token sesi. Sesi akan tamat secara automatik
            selepas <strong class="font-semibold text-slate-600">4 jam</strong>.
          </p>
        </div>
      </div>
    </main>
  </div>
</template>
