<script setup>
import { computed, ref } from 'vue';
import {
  ShieldCheck,
  Download,
  CheckCircle2,
  XCircle,
  Minus,
  Clock,
  Trophy,
  Target,
  ListChecks,
  ExternalLink,
  FolderUp,
  LockKeyhole,
  Sparkles,
  ArrowLeft,
  FileText
} from '@lucide/vue';
import AppLogo from '../AppLogo.vue';
import AppSpinner from '../AppSpinner.vue';
import { formatScore } from '../../lib/format';
import { toastSuccess, toastError } from '../../lib/toast';

const props = defineProps({
  result: { type: Object, required: true },
  attempt: { type: Object, required: true }
});
const emit = defineEmits(['restart']);

const pdfLoading = ref(false);

const student = computed(() => props.attempt.student || {});
const config = computed(() => props.attempt.config || {});
const isExam = computed(() => props.result.mode === 'exam' || props.attempt.mode === 'exam');
const subjectLabel = computed(() => `${config.value.kod || ''} ${config.value.subjek || ''}`.trim());
const percentage = computed(() => Math.max(0, Math.min(100, Number(props.result.percentage) || 0)));
const scoreText = computed(() => formatScore(props.result.score));
const details = computed(() => (Array.isArray(props.result.details) ? props.result.details : []));
const detailsMap = computed(() => new Map(details.value.map((item) => [Number(item.q), item])));

const ringCircuit = 2 * Math.PI * 54;
const ringOffset = computed(() => ringCircuit * (1 - percentage.value / 100));

const motivation = computed(() => {
  if (percentage.value >= 80) {
    return {
      text: 'Cemerlang! Penguasaan Ulum Quran anda sangat baik.',
      box: 'border-amber-200 bg-amber-50 text-amber-900',
      icon: Sparkles
    };
  }
  if (percentage.value >= 50) {
    return {
      text: 'Baik! Anda memahami sebahagian besar modul. Ulang kaji bahagian yang tersilap.',
      box: 'border-emerald-200 bg-emerald-50 text-emerald-900',
      icon: CheckCircle2
    };
  }
  return {
    text: 'Teruskan usaha! Ulang kaji nota modul dan cuba lagi pada latihan seterusnya.',
    box: 'border-sky-200 bg-sky-50 text-sky-900',
    icon: Target
  };
});

const reviewItems = computed(() => {
  if (isExam.value) return [];
  const questions = props.attempt.questions || [];
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const order = Array.isArray(props.attempt.order) && props.attempt.order.length
    ? props.attempt.order
    : questions.map((q) => q.id);

  return order
    .map((qid, index) => {
      const question = questionMap.get(qid);
      const detail = detailsMap.value.get(Number(qid));
      if (!question || !detail) return null;
      const selected = Number.isInteger(detail.selected) ? detail.selected : null;
      const selectedText = selected === null ? null : question.options[selected];
      const correctText =
        Number.isInteger(detail.correct) && question.options[detail.correct] !== undefined
          ? question.options[detail.correct]
          : '-';
      return {
        no: index + 1,
        qid,
        question,
        selectedText,
        correctText,
        isCorrect: !!detail.isCorrect,
        explanation: String(detail.explanation || '').trim()
      };
    })
    .filter(Boolean);
});

async function downloadPdf() {
  if (pdfLoading.value) return;
  pdfLoading.value = true;
  try {
    const { downloadResultPdf } = await import('../../lib/pdf.js');
    await downloadResultPdf({ result: props.result, attempt: props.attempt });
    toastSuccess('PDF skrip jawapan berjaya dijana.');
  } catch (error) {
    console.error('Gagal menjana PDF:', error);
    toastError('Maaf, PDF gagal dijana. Sila cuba lagi.');
  } finally {
    pdfLoading.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-soft-pattern">
    <header class="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
      <AppLogo />
      <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">
        <ShieldCheck class="h-3.5 w-3.5" />
        Markah Disahkan Pelayan
      </span>
    </header>

    <main class="mx-auto w-full max-w-5xl flex-1 px-4 pb-12 pt-2 sm:px-6">
      <!-- Result hero -->
      <section class="card mb-6 overflow-hidden">
        <div class="bg-hero-pattern relative px-6 py-7 text-white sm:px-9 sm:py-8">
          <div class="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full border border-white/10"></div>
          <div class="pointer-events-none absolute -bottom-24 -left-12 h-56 w-56 rounded-full border border-white/10"></div>

          <div class="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div class="min-w-0">
              <p class="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-300">Keputusan Ujian</p>
              <h1 class="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">Tahniah, {{ student.name }}!</h1>
              <p class="mt-2 text-sm text-emerald-50/85">
                {{ subjectLabel }} · Semester {{ config.semester }}
              </p>
              <div class="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold">
                <span class="rounded-full bg-white/10 px-3 py-1 text-emerald-50 ring-1 ring-white/15">
                  {{ student.matric }}
                </span>
                <span class="rounded-full bg-white/10 px-3 py-1 text-emerald-50 ring-1 ring-white/15">
                  Kelas {{ student.className }}
                </span>
                <span
                  class="inline-flex items-center gap-1.5 rounded-full px-3 py-1"
                  :class="isExam ? 'bg-amber-400 text-emerald-950' : 'bg-emerald-400/20 text-emerald-50 ring-1 ring-emerald-300/30'"
                >
                  <component :is="isExam ? LockKeyhole : CheckCircle2" class="h-3.5 w-3.5" />
                  {{ isExam ? 'Mod Peperiksaan' : 'Mod Latihan' }}
                </span>
              </div>
            </div>

            <div class="animate-score-pop flex shrink-0 items-center gap-4 rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur-sm sm:flex-col sm:gap-1 sm:px-6 sm:py-5">
              <div class="relative h-28 w-28 sm:h-32 sm:w-32">
                <svg viewBox="0 0 128 128" class="h-full w-full -rotate-90">
                  <defs>
                    <linearGradient id="scoreRingGradient" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stop-color="#fbbf24" />
                      <stop offset="100%" stop-color="#34d399" />
                    </linearGradient>
                  </defs>
                  <circle cx="64" cy="64" r="54" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="10" />
                  <circle
                    cx="64"
                    cy="64"
                    r="54"
                    fill="none"
                    stroke="url(#scoreRingGradient)"
                    stroke-width="10"
                    stroke-linecap="round"
                    :stroke-dasharray="ringCircuit"
                    :stroke-dashoffset="ringOffset"
                    class="transition-all duration-700"
                  />
                </svg>
                <div class="absolute inset-0 flex flex-col items-center justify-center">
                  <span class="text-3xl font-extrabold leading-none tabular-nums">{{ scoreText }}</span>
                  <span class="mt-1 text-[11px] font-semibold text-emerald-100/80">/ 20 markah</span>
                </div>
              </div>
              <p class="text-center text-xs font-bold text-amber-300">{{ percentage }}%</p>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4 sm:p-6">
          <div class="rounded-xl bg-emerald-50/70 p-3.5 ring-1 ring-emerald-100">
            <div class="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 class="h-3.5 w-3.5" />
              Betul
            </div>
            <p class="mt-1.5 text-xl font-extrabold tabular-nums text-emerald-950">{{ result.correct }} / {{ result.total }}</p>
          </div>
          <div class="rounded-xl bg-rose-50/70 p-3.5 ring-1 ring-rose-100">
            <div class="flex items-center gap-1.5 text-[11px] font-semibold text-rose-700">
              <XCircle class="h-3.5 w-3.5" />
              Salah
            </div>
            <p class="mt-1.5 text-xl font-extrabold tabular-nums text-rose-950">{{ result.incorrect }} / {{ result.total }}</p>
          </div>
          <div class="rounded-xl bg-amber-50/70 p-3.5 ring-1 ring-amber-100">
            <div class="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700">
              <Target class="h-3.5 w-3.5" />
              Peratusan
            </div>
            <p class="mt-1.5 text-xl font-extrabold tabular-nums text-amber-950">{{ percentage }}%</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
            <div class="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <Clock class="h-3.5 w-3.5" />
              Masa Diambil
            </div>
            <p class="mt-1.5 text-xl font-extrabold tabular-nums text-slate-900">{{ result.time }}</p>
          </div>
        </div>
      </section>

      <div class="mb-6 flex items-start gap-3 rounded-2xl border p-4 text-sm" :class="motivation.box">
        <component :is="motivation.icon" class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="font-medium leading-relaxed">{{ motivation.text }}</p>
      </div>

      <!-- Actions / drive -->
      <section class="card mb-6 p-5 sm:p-6">
        <div class="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <h2 class="flex items-center gap-2 text-base font-bold text-slate-900">
              <FileText class="h-4 w-4 text-emerald-700" />
              Skrip Jawapan PDF
            </h2>
            <p class="mt-1.5 max-w-xl text-sm leading-relaxed text-slate-500">
              Muat turun skrip jawapan anda dalam format PDF Bahasa Arab sebagai rekod dan untuk diserahkan kepada pensyarah.
            </p>
            <div v-if="config.driveLink" class="mt-3">
              <a
                :href="config.driveLink"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-4 hover:text-emerald-900"
              >
                <FolderUp class="h-4 w-4" />
                Muat Naik ke Google Drive Pensyarah
                <ExternalLink class="h-3.5 w-3.5" />
              </a>
            </div>
            <p v-else class="mt-3 text-xs text-slate-400">Pautan Google Drive belum disediakan. Sila serahkan PDF kepada pensyarah.</p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="btn-secondary" @click="emit('restart')">
              <ArrowLeft class="h-4 w-4" />
              Kembali
            </button>
            <button type="button" class="btn-primary" :disabled="pdfLoading" @click="downloadPdf">
              <template v-if="pdfLoading">
                <AppSpinner size="h-4 w-4" />
                Menjana PDF...
              </template>
              <template v-else>
                <Download class="h-4 w-4" />
                Muat Turun Skrip Jawapan (PDF)
              </template>
            </button>
          </div>
        </div>
      </section>

      <!-- Answer review (practice) -->
      <section v-if="!isExam" class="card p-5 sm:p-6">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="flex items-center gap-2 text-base font-bold text-slate-900">
              <ListChecks class="h-4 w-4 text-emerald-700" />
              Semakan Jawapan
            </h2>
            <p class="mt-1 text-sm text-slate-500">Klik setiap soalan untuk melihat jawapan dan penerangan.</p>
          </div>
          <span class="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            {{ reviewItems.length }} soalan
          </span>
        </div>

        <div class="space-y-2.5">
          <details
            v-for="item in reviewItems"
            :key="item.qid"
            class="group overflow-hidden rounded-xl border border-slate-200 bg-white open:border-emerald-200 open:bg-emerald-50/20"
          >
            <summary class="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 transition hover:bg-slate-50/80 [&::-webkit-details-marker]:hidden">
              <span
                class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                :class="item.isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'"
              >
                {{ item.no }}
              </span>
              <span class="line-clamp-1 flex-1 text-start font-arabic text-base leading-relaxed text-slate-800" dir="auto">
                {{ item.question.q }}
              </span>
              <span
                class="badge shrink-0"
                :class="item.isCorrect ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'"
              >
                <component :is="item.isCorrect ? CheckCircle2 : XCircle" class="h-3 w-3" />
                {{ item.isCorrect ? 'Betul' : item.selectedText === null ? 'Tidak dijawab' : 'Salah' }}
              </span>
            </summary>

            <div class="border-t border-slate-100 px-4 py-4">
              <p class="font-arabic text-lg leading-[1.9] text-slate-900" dir="auto">{{ item.question.q }}</p>

              <div class="mt-4 grid gap-2.5 sm:grid-cols-2">
                <div
                  class="rounded-xl border px-4 py-3"
                  :class="item.isCorrect ? 'border-emerald-200 bg-emerald-50/70' : 'border-rose-200 bg-rose-50/70'"
                >
                  <p class="text-[11px] font-bold uppercase tracking-wide" :class="item.isCorrect ? 'text-emerald-700' : 'text-rose-700'">
                    Jawapan anda
                  </p>
                  <p v-if="item.selectedText !== null" class="mt-1.5 font-arabic text-lg leading-relaxed text-slate-900" dir="auto">
                    {{ item.selectedText }}
                  </p>
                  <p v-else class="mt-1.5 flex items-center gap-1.5 text-sm italic text-slate-500">
                    <Minus class="h-3.5 w-3.5" />
                    Tidak dijawab / masa tamat
                  </p>
                </div>
                <div class="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                  <p class="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Jawapan betul</p>
                  <p class="mt-1.5 font-arabic text-lg leading-relaxed text-slate-900" dir="auto">{{ item.correctText }}</p>
                </div>
              </div>

              <div v-if="item.explanation" class="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600 ring-1 ring-slate-100">
                <span class="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400">Penerangan</span>
                <span dir="auto">{{ item.explanation }}</span>
              </div>
            </div>
          </details>
        </div>
      </section>

      <!-- Exam privacy note -->
      <section v-else class="card flex items-start gap-3 p-5 sm:p-6">
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100">
          <LockKeyhole class="h-4 w-4" />
        </span>
        <div>
          <h2 class="text-base font-bold text-slate-900">Mod Peperiksaan</h2>
          <p class="mt-1 text-sm leading-relaxed text-slate-500">
            Markah telah dikira dan disahkan oleh pelayan. Semakan jawapan terperinci tidak dipaparkan dalam mod peperiksaan.
          </p>
        </div>
      </section>
    </main>
  </div>
</template>
