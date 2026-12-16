<script setup>
import { computed, ref, watch } from 'vue';
import {
  ShieldCheck,
  GraduationCap,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  IdCard,
  Timer,
  ListChecks,
  Trophy,
  LockKeyhole,
  BookOpenText,
  Info,
  AlertCircle,
  ClipboardList
} from '@lucide/vue';
import AppLogo from '../AppLogo.vue';
import AppSpinner from '../AppSpinner.vue';

const props = defineProps({
  info: { type: Object, required: true },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  initialMatric: { type: String, default: '' }
});
const emit = defineEmits(['submit']);

const matric = ref(props.initialMatric || '');
const code = ref('');
const showCode = ref(false);
const localError = ref('');

watch(
  () => props.initialMatric,
  (value) => {
    if (!matric.value && value) matric.value = value;
  }
);

const config = computed(() => props.info.config || {});
const isExam = computed(() => config.value.mode === 'exam');
const errorMessage = computed(() => localError.value || props.error);
const subjectLabel = computed(() => `${config.value.kod || ''} ${config.value.subjek || ''}`.trim());

function submit() {
  localError.value = '';
  const studentMatric = matric.value.trim().toUpperCase();
  const accessCode = code.value.trim();
  if (!studentMatric && !accessCode) {
    localError.value = 'Sila masukkan nombor matrik dan kod akses.';
    return;
  }
  if (!studentMatric) {
    localError.value = 'Sila masukkan nombor matrik anda.';
    return;
  }
  if (!accessCode) {
    localError.value = 'Sila masukkan kod akses kelas.';
    return;
  }
  emit('submit', { matric: studentMatric, code: accessCode });
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-soft-pattern">
    <header class="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
      <AppLogo />
      <RouterLink
        to="/admin"
        class="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm backdrop-blur transition hover:border-emerald-300 hover:text-emerald-800"
      >
        <ShieldCheck class="h-4 w-4" />
        Panel Pentadbir
      </RouterLink>
    </header>

    <main class="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 pb-10 pt-2 sm:px-6">
      <div class="grid w-full items-stretch gap-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-8">
        <!-- Hero / instructions -->
        <section class="bg-hero-pattern relative overflow-hidden rounded-3xl p-7 text-white shadow-2xl shadow-emerald-950/25 sm:p-9">
          <div class="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/10"></div>
          <div class="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full border border-amber-300/20"></div>
          <div class="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full border border-white/10"></div>

          <div class="relative">
            <div class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-50 ring-1 ring-white/15">
                <ShieldCheck class="h-3.5 w-3.5 text-amber-300" />
                Penilaian Disahkan Pelayan
              </span>
              <span
                class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
                :class="isExam ? 'bg-amber-400 text-emerald-950' : 'bg-emerald-400/20 text-emerald-50 ring-1 ring-emerald-300/30'"
              >
                <component :is="isExam ? LockKeyhole : BookOpenText" class="h-3.5 w-3.5" />
                {{ isExam ? 'Mod Peperiksaan' : 'Mod Latihan' }}
              </span>
            </div>

            <p class="mt-7 text-xs font-bold uppercase tracking-[0.22em] text-amber-300">{{ config.kod }}</p>
            <h1 class="mt-2 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
              {{ config.subjek }}
            </h1>
            <p class="mt-2 text-sm font-medium text-emerald-100/85">Ujian Pertengahan Semester · {{ config.semester }}</p>

            <div class="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div class="rounded-2xl bg-white/10 p-3 ring-1 ring-white/10 backdrop-blur-sm">
                <ListChecks class="h-4 w-4 text-amber-300" />
                <p class="mt-2 text-lg font-extrabold leading-none">{{ info.questionCount }}</p>
                <p class="mt-1 text-[11px] font-medium text-emerald-100/75">Soalan</p>
              </div>
              <div class="rounded-2xl bg-white/10 p-3 ring-1 ring-white/10 backdrop-blur-sm">
                <Trophy class="h-4 w-4 text-amber-300" />
                <p class="mt-2 text-lg font-extrabold leading-none">{{ info.totalMarks }}</p>
                <p class="mt-1 text-[11px] font-medium text-emerald-100/75">Jumlah markah</p>
              </div>
              <div class="rounded-2xl bg-white/10 p-3 ring-1 ring-white/10 backdrop-blur-sm">
                <Timer class="h-4 w-4 text-amber-300" />
                <p class="mt-2 text-lg font-extrabold leading-none">{{ config.maxTime }}s</p>
                <p class="mt-1 text-[11px] font-medium text-emerald-100/75">Setiap soalan</p>
              </div>
              <div class="rounded-2xl bg-white/10 p-3 ring-1 ring-white/10 backdrop-blur-sm">
                <GraduationCap class="h-4 w-4 text-amber-300" />
                <p class="mt-2 text-lg font-extrabold leading-none">{{ config.totalMin }}m</p>
                <p class="mt-1 text-[11px] font-medium text-emerald-100/75">Jumlah masa</p>
              </div>
            </div>

            <div class="mt-7">
              <h2 class="flex items-center gap-2 text-sm font-bold text-white">
                <ClipboardList class="h-4 w-4 text-amber-300" />
                Arahan Ujian
              </h2>
              <ol class="mt-3 space-y-2.5 text-[13px] leading-relaxed text-emerald-50/90">
                <li class="flex gap-2.5">
                  <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-amber-300">1</span>
                  <span>Log masuk menggunakan <strong class="font-semibold text-white">nombor matrik</strong> dan <strong class="font-semibold text-white">kod akses kelas</strong> anda.</span>
                </li>
                <li class="flex gap-2.5">
                  <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-amber-300">2</span>
                  <span>Setiap soalan mempunyai had masa <strong class="font-semibold text-white">{{ config.maxTime }} saat</strong>. Jika masa tamat, soalan itu dikira salah dan ujian bergerak ke soalan seterusnya.</span>
                </li>
                <li class="flex gap-2.5">
                  <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-amber-300">3</span>
                  <span>Jumlah masa keseluruhan ialah <strong class="font-semibold text-white">{{ config.totalMin }} minit</strong>. Jawapan dihantar secara automatik apabila masa tamat.</span>
                </li>
                <li class="flex gap-2.5">
                  <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-amber-300">4</span>
                  <span v-if="isExam">Jawapan akan dikunci apabila anda meneruskan ke soalan seterusnya. Markah dikira oleh pelayan dan tidak dipaparkan sehingga ujian dihantar.</span>
                  <span v-else>Maklum balas dan penerangan jawapan dipaparkan serta-merta selepas setiap soalan dijawab.</span>
                </li>
                <li class="flex gap-2.5">
                  <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-amber-300">5</span>
                  <span>Selepas selesai, muat turun <strong class="font-semibold text-white">Skrip Jawapan PDF</strong> dan muat naik ke pautan Google Drive pensyarah.</span>
                </li>
              </ol>
            </div>
          </div>
        </section>

        <!-- Login form -->
        <section class="card flex flex-col justify-center p-6 sm:p-8">
          <div class="mx-auto w-full max-w-sm">
            <div class="mb-6">
              <span class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                <LockKeyhole class="h-5 w-5" />
              </span>
              <h2 class="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">Log Masuk Ujian</h2>
              <p class="mt-1.5 text-sm leading-relaxed text-slate-500">
                Masukkan maklumat anda untuk memulakan atau menyambung percubaan.
              </p>
            </div>

            <form class="space-y-4" novalidate @submit.prevent="submit">
              <div>
                <label for="login-matric" class="label">Nombor Matrik</label>
                <div class="relative">
                  <IdCard class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-matric"
                    v-model="matric"
                    class="input pl-10 uppercase placeholder:normal-case"
                    type="text"
                    inputmode="text"
                    autocomplete="username"
                    autocapitalize="characters"
                    spellcheck="false"
                    placeholder="Contoh: DTP230101"
                    :disabled="loading"
                  />
                </div>
              </div>

              <div>
                <label for="login-code" class="label">Kod Akses Kelas</label>
                <div class="relative">
                  <KeyRound class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-code"
                    v-model="code"
                    class="input pl-10 pr-11"
                    :type="showCode ? 'text' : 'password'"
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck="false"
                    placeholder="Masukkan kod akses"
                    :disabled="loading"
                  />
                  <button
                    type="button"
                    class="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    :aria-label="showCode ? 'Sembunyikan kod' : 'Tunjukkan kod'"
                    :disabled="loading"
                    @click="showCode = !showCode"
                  >
                    <component :is="showCode ? EyeOff : Eye" class="h-4 w-4" />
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
                  Menyemak...
                </template>
                <template v-else>
                  Mula Ujian
                  <ArrowRight class="h-4 w-4" />
                </template>
              </button>
            </form>

            <div class="mt-6 flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100">
              <Info class="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <p>
                Nama dan kelas diambil daripada senarai rasmi kelas. Setiap matrik hanya dibenarkan
                <strong class="font-semibold text-slate-600">satu percubaan</strong>.
              </p>
            </div>

            <p class="mt-6 text-center text-xs text-slate-400">{{ subjectLabel }}</p>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>
