<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ArrowLeft,
  Lock,
  LockKeyhole,
  ShieldCheck,
  Timer,
  ListChecks,
  CircleCheck,
  CircleX,
  Eye
} from '@lucide/vue';
import AppLogo from '../AppLogo.vue';
import AppModal from '../AppModal.vue';
import { formatClock, formatScore } from '../../lib/format';
import { loadProgress, saveProgress } from '../../lib/progress';
import { toastInfo } from '../../lib/toast';

const props = defineProps({
  attempt: { type: Object, required: true },
  submitting: { type: Boolean, default: false }
});
const emit = defineEmits(['finish']);

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];
const TOTAL_MARKS = 20;

const mode = computed(() => (props.attempt.mode === 'exam' ? 'exam' : 'practice'));
const isExam = computed(() => mode.value === 'exam');
const questions = computed(() => props.attempt.questions || []);
const order = computed(() =>
  Array.isArray(props.attempt.order) && props.attempt.order.length
    ? props.attempt.order
    : questions.value.map((item) => item.id)
);
const config = computed(() => props.attempt.config || {});
const student = computed(() => props.attempt.student || {});
const total = computed(() => questions.value.length);
const maxTime = computed(() => Math.max(1, Number(config.value.maxTime) || 180));
const questionMap = computed(() => {
  const map = new Map();
  questions.value.forEach((item) => map.set(item.id, item));
  return map;
});
const sortedQuestionIds = computed(() => questions.value.map((item) => item.id).sort((a, b) => a - b));

const currentPos = ref(0);
const viewPos = ref(0);
const answers = reactive({});
const locked = reactive({});
const timedOut = reactive({});
const remaining = ref(maxTime.value);
const finishing = ref(false);
const showConfirm = ref(false);
const nowMs = ref(Date.now());
const deadlineMs = ref(Date.now());

let overallTimer = null;
let questionTimer = null;
let advanceTimer = null;

const currentQid = computed(() => order.value[currentPos.value]);
const viewQid = computed(() => order.value[viewPos.value]);
const currentQuestion = computed(() => questionMap.value.get(currentQid.value));
const viewQuestion = computed(() => questionMap.value.get(viewQid.value));
const isReviewing = computed(() => viewPos.value !== currentPos.value);
const currentLocked = computed(() => !!locked[currentQid.value]);
const viewLocked = computed(() => !!locked[viewQid.value]);
const viewTimedOut = computed(() => !!timedOut[viewQid.value]);
const viewSelected = computed(() => {
  const qid = viewQid.value;
  const value = answers[qid];
  return Number.isInteger(value) ? value : null;
});
const viewOptions = computed(() => {
  const question = viewQuestion.value;
  if (!question) return [];
  return question.options.map((text, originalIndex) => ({ originalIndex, text }));
});

const lockedCount = computed(
  () => order.value.filter((qid) => !!locked[qid]).length
);
const answeredCount = computed(
  () =>
    sortedQuestionIds.value.filter(
      (qid) => Number.isInteger(answers[qid]) && !timedOut[qid]
    ).length
);
const unansweredCount = computed(() => Math.max(0, total.value - answeredCount.value));
const progressPercent = computed(() =>
  total.value ? Math.round((lockedCount.value / total.value) * 100) : 0
);
const practiceCorrectCount = computed(
  () =>
    sortedQuestionIds.value.filter((qid) => {
      if (!locked[qid] || timedOut[qid]) return false;
      const question = questionMap.value.get(qid);
      return question && Number.isInteger(question.correct) && answers[qid] === question.correct;
    }).length
);
const practiceScore = computed(() => {
  if (!total.value) return 0;
  return Math.round((practiceCorrectCount.value * TOTAL_MARKS) / total.value * 10) / 10;
});
const studentInitials = computed(() => {
  const parts = String(student.value.name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'P';
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('');
});

const overallSeconds = computed(() =>
  Math.max(0, Math.ceil((deadlineMs.value - nowMs.value) / 1000))
);
const overallTone = computed(() => {
  if (overallSeconds.value <= 120) return 'bg-rose-50 text-rose-700 ring-rose-200';
  if (overallSeconds.value <= 600) return 'bg-amber-50 text-amber-800 ring-amber-200';
  return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
});

const questionTimerTone = computed(() => {
  if (viewLocked.value) return 'bg-slate-100 text-slate-500 ring-slate-200';
  if (isReviewing.value) return 'bg-sky-50 text-sky-700 ring-sky-200';
  if (remaining.value <= 10) return 'bg-rose-50 text-rose-700 ring-rose-200';
  if (remaining.value <= 30) return 'bg-amber-50 text-amber-800 ring-amber-200';
  return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
});

const questionTimerLabel = computed(() => {
  if (isReviewing.value) return 'Semakan';
  if (viewLocked.value) return isExam.value ? 'Dikunci' : 'Selesai';
  return formatClock(remaining.value);
});

const feedback = computed(() => {
  if (isExam.value || !viewLocked.value) return null;
  const question = viewQuestion.value;
  if (!question) return null;
  const correctIndex = Number.isInteger(question.correct) ? question.correct : -1;
  const isCorrect = !viewTimedOut.value && viewSelected.value === correctIndex;
  const explanation = String(question.explanation || '').trim();

  if (viewTimedOut.value) {
    return {
      tone: 'border-amber-200 bg-amber-50/80',
      iconWrap: 'bg-amber-100 text-amber-700',
      icon: Clock,
      title: 'text-amber-900',
      titleText: 'Masa Tamat',
      text: explanation ? `Masa habis. ${explanation}` : 'Masa untuk soalan ini telah tamat. Jawapan yang betul ditandakan di atas.'
    };
  }
  if (isCorrect) {
    return {
      tone: 'border-emerald-200 bg-emerald-50/80',
      iconWrap: 'bg-emerald-100 text-emerald-700',
      icon: CircleCheck,
      title: 'text-emerald-900',
      titleText: 'Betul!',
      text: explanation || 'Jawapan anda tepat.'
    };
  }
  return {
    tone: 'border-rose-200 bg-rose-50/80',
    iconWrap: 'bg-rose-100 text-rose-700',
    icon: CircleX,
    title: 'text-rose-900',
    titleText: 'Salah',
    text: explanation || 'Jawapan yang betul telah ditandakan di atas.'
  };
});

function computeDeadline() {
  const expires = Date.parse(props.attempt.expires || '');
  const serverNow = Date.parse(props.attempt.serverTime || '');
  if (!Number.isNaN(expires)) {
    const remainingOnServer = Number.isNaN(serverNow) ? expires - Date.now() : expires - serverNow;
    return Date.now() + Math.max(0, remainingOnServer);
  }
  return Date.now() + (Number(config.value.totalMin) || 120) * 60000;
}

function persist() {
  if (!props.attempt.token) return;
  saveProgress(props.attempt.token, {
    token: props.attempt.token,
    currentPos: currentPos.value,
    viewPos: viewPos.value,
    answers: { ...answers },
    locked: { ...locked },
    timedOut: { ...timedOut },
    remaining: remaining.value
  });
}

function restoreOrInit() {
  const saved = loadProgress(props.attempt.token);
  const validIds = new Set(sortedQuestionIds.value);
  let restored = false;

  if (
    saved &&
    saved.token === props.attempt.token &&
    Number.isInteger(saved.currentPos) &&
    saved.currentPos >= 0 &&
    saved.currentPos < total.value
  ) {
    restored = true;
    currentPos.value = saved.currentPos;
    viewPos.value =
      Number.isInteger(saved.viewPos) && saved.viewPos >= 0 && saved.viewPos <= currentPos.value
        ? saved.viewPos
        : saved.currentPos;

    sortedQuestionIds.value.forEach((qid) => {
      if (saved.answers && Object.prototype.hasOwnProperty.call(saved.answers, qid) && Number.isInteger(saved.answers[qid])) {
        answers[qid] = saved.answers[qid];
      }
      if (saved.locked && saved.locked[qid]) locked[qid] = true;
      if (saved.timedOut && saved.timedOut[qid]) timedOut[qid] = true;
      if (timedOut[qid]) answers[qid] = null;
    });

    remaining.value = Number.isFinite(Number(saved.remaining))
      ? Math.max(0, Math.floor(Number(saved.remaining)))
      : maxTime.value;

    if (
      viewPos.value === currentPos.value &&
      !locked[currentQid.value] &&
      Number.isFinite(Number(saved.savedAt))
    ) {
      const elapsed = Math.floor((Date.now() - Number(saved.savedAt)) / 1000);
      if (elapsed > 0) remaining.value = Math.max(0, remaining.value - elapsed);
    }
  } else {
    currentPos.value = 0;
    viewPos.value = 0;
    remaining.value = maxTime.value;
  }

  // Guard against stale saved data that references removed questions.
  if (!validIds.has(currentQid.value)) {
    currentPos.value = 0;
    viewPos.value = 0;
  }
  return restored;
}

function clearQuestionTimer() {
  if (questionTimer) {
    clearInterval(questionTimer);
    questionTimer = null;
  }
}

function canRunQuestionTimer() {
  return (
    !finishing.value &&
    !props.submitting &&
    viewPos.value === currentPos.value &&
    !currentLocked.value &&
    remaining.value > 0
  );
}

function resumeQuestionTimer() {
  clearQuestionTimer();
  if (!canRunQuestionTimer()) {
    if (remaining.value <= 0 && viewPos.value === currentPos.value && !currentLocked.value && !finishing.value) {
      handleQuestionTimeout();
    }
    return;
  }
  questionTimer = setInterval(() => {
    if (!canRunQuestionTimer()) {
      clearQuestionTimer();
      return;
    }
    remaining.value = Math.max(0, remaining.value - 1);
    persist();
    if (remaining.value <= 0) {
      clearQuestionTimer();
      handleQuestionTimeout();
    }
  }, 1000);
}

function pauseQuestionTimer() {
  clearQuestionTimer();
}

function enterQuestion(pos) {
  currentPos.value = pos;
  viewPos.value = pos;
  remaining.value = maxTime.value;
  persist();
  resumeQuestionTimer();
}

function lockQuestion(qid, isTimeout) {
  locked[qid] = true;
  if (isTimeout) {
    timedOut[qid] = true;
    answers[qid] = null;
  }
  pauseQuestionTimer();
  persist();
}

function handleQuestionTimeout() {
  if (finishing.value || props.submitting) return;
  const qid = currentQid.value;
  if (!qid && qid !== 0) return;
  if (locked[qid]) return;
  lockQuestion(qid, true);

  if (isExam.value) {
    toastInfo('Masa tamat untuk soalan ini.', 2400);
    if (advanceTimer) clearTimeout(advanceTimer);
    if (currentPos.value < total.value - 1) {
      advanceTimer = setTimeout(() => {
        advanceTimer = null;
        if (finishing.value || props.submitting) return;
        if (currentPos.value < total.value - 1) {
          enterQuestion(currentPos.value + 1);
        }
      }, 1000);
    }
  }
}

function chooseOption(originalIndex) {
  if (finishing.value || props.submitting || isReviewing.value) return;
  const qid = viewQid.value;
  if (locked[qid]) return;

  if (isExam.value) {
    answers[qid] = answers[qid] === originalIndex ? null : originalIndex;
    persist();
    return;
  }

  answers[qid] = originalIndex;
  lockQuestion(qid, false);
}

function optionClasses(originalIndex) {
  const selected = viewSelected.value === originalIndex;
  const base =
    'group flex w-full items-start gap-3.5 rounded-2xl border px-4 py-3.5 text-start transition sm:px-5';
  const question = viewQuestion.value;

  if (!isExam.value && viewLocked.value) {
    const correctIndex = question && Number.isInteger(question.correct) ? question.correct : -1;
    if (originalIndex === correctIndex) {
      return `${base} border-emerald-400 bg-emerald-50 text-emerald-950 shadow-sm`;
    }
    if (selected) {
      return `${base} border-rose-300 bg-rose-50 text-rose-950`;
    }
    return `${base} border-slate-200 bg-slate-50/80 text-slate-500`;
  }

  if (selected) {
    return `${base} border-emerald-500 bg-emerald-50/80 text-emerald-950 shadow-sm ring-2 ring-emerald-500/15`;
  }
  if (viewLocked.value) {
    return `${base} border-slate-200 bg-slate-50/80 text-slate-500`;
  }
  return `${base} border-slate-200 bg-white text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/40 hover:shadow-sm`;
}

function optionBadgeClasses(originalIndex) {
  const selected = viewSelected.value === originalIndex;
  if (!isExam.value && viewLocked.value) {
    const question = viewQuestion.value;
    const correctIndex = question && Number.isInteger(question.correct) ? question.correct : -1;
    if (originalIndex === correctIndex) return 'border-emerald-300 bg-emerald-600 text-white';
    if (selected) return 'border-rose-300 bg-rose-500 text-white';
    return 'border-slate-200 bg-white text-slate-400';
  }
  if (selected) return 'border-emerald-500 bg-emerald-600 text-white';
  if (viewLocked.value) return 'border-slate-200 bg-white text-slate-400';
  return 'border-slate-200 bg-slate-50 text-slate-600 group-hover:border-emerald-200 group-hover:bg-emerald-50 group-hover:text-emerald-800';
}

function goNext() {
  if (finishing.value || props.submitting) return;
  if (advanceTimer) {
    clearTimeout(advanceTimer);
    advanceTimer = null;
  }
  if (isReviewing.value) {
    returnToCurrent();
    return;
  }

  const qid = currentQid.value;

  if (isExam.value) {
    if (!locked[qid]) {
      locked[qid] = true;
      pauseQuestionTimer();
      persist();
    }
    if (currentPos.value < total.value - 1) {
      enterQuestion(currentPos.value + 1);
    } else {
      requestSubmit();
    }
    return;
  }

  if (!locked[qid]) return;
  if (currentPos.value < total.value - 1) {
    enterQuestion(currentPos.value + 1);
  } else {
    finishAttempt(false);
  }
}

function requestSubmit() {
  if (finishing.value || props.submitting) return;
  if (isReviewing.value) viewPos.value = currentPos.value;
  if (isExam.value && !currentLocked.value) {
    pauseQuestionTimer();
  }
  showConfirm.value = true;
  persist();
}

function cancelSubmit() {
  showConfirm.value = false;
  if (viewPos.value === currentPos.value && !currentLocked.value) {
    resumeQuestionTimer();
  }
}

function confirmSubmit() {
  showConfirm.value = false;
  finishAttempt(false);
}

function buildAnswersParam() {
  return sortedQuestionIds.value
    .map((qid) => {
      if (locked[qid] && timedOut[qid]) return `${qid}:-1`;
      const selected = answers[qid];
      return Number.isInteger(selected) ? `${qid}:${selected}` : `${qid}:-1`;
    })
    .join(',');
}

function finishAttempt(auto) {
  if (finishing.value) return;
  finishing.value = true;
  showConfirm.value = false;
  pauseQuestionTimer();
  if (overallTimer) {
    clearInterval(overallTimer);
    overallTimer = null;
  }
  if (advanceTimer) {
    clearTimeout(advanceTimer);
    advanceTimer = null;
  }
  persist();
  emit('finish', { answers: buildAnswersParam(), auto: !!auto });
}

function goToPosition(pos) {
  if (finishing.value || props.submitting) return;
  if (pos === viewPos.value) return;
  const targetQid = order.value[pos];
  if (!targetQid && targetQid !== 0) return;
  if (pos === currentPos.value) {
    viewPos.value = currentPos.value;
    if (!currentLocked.value) resumeQuestionTimer();
    persist();
    return;
  }
  if (!locked[targetQid]) return;
  viewPos.value = pos;
  pauseQuestionTimer();
  persist();
}

function returnToCurrent() {
  if (!isReviewing.value) return;
  viewPos.value = currentPos.value;
  if (!currentLocked.value) resumeQuestionTimer();
  persist();
}

function paletteClasses(pos) {
  const base =
    'inline-flex h-9 w-full items-center justify-center rounded-lg text-xs font-bold tabular-nums transition';
  const qid = order.value[pos];
  const isActive = pos === viewPos.value;
  if (isActive) {
    return `${base} border-2 border-emerald-600 bg-white text-emerald-800 ring-2 ring-emerald-500/20`;
  }
  if (locked[qid]) {
    return `${base} bg-emerald-600 text-white hover:bg-emerald-700`;
  }
  if (pos === currentPos.value) {
    return `${base} border border-amber-300 bg-amber-50 text-amber-800`;
  }
  return `${base} cursor-not-allowed border border-slate-200 bg-slate-50 text-slate-400`;
}

function paletteDisabled(pos) {
  const qid = order.value[pos];
  return !(pos === currentPos.value || locked[qid]);
}

function onBeforeUnload(event) {
  if (finishing.value || props.submitting) return;
  event.preventDefault();
  event.returnValue = '';
}

function overallTick() {
  nowMs.value = Date.now();
  if (!finishing.value && deadlineMs.value - nowMs.value <= 0) {
    finishAttempt(true);
  }
}

onMounted(() => {
  deadlineMs.value = computeDeadline();
  nowMs.value = Date.now();
  restoreOrInit();
  overallTimer = setInterval(overallTick, 250);
  window.addEventListener('beforeunload', onBeforeUnload);

  if (viewPos.value === currentPos.value && !currentLocked.value) {
    if (remaining.value <= 0) handleQuestionTimeout();
    else resumeQuestionTimer();
  }
  persist();
});

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload);
  if (overallTimer) clearInterval(overallTimer);
  if (advanceTimer) clearTimeout(advanceTimer);
  clearQuestionTimer();
});
</script>

<template>
  <div class="flex min-h-screen flex-col bg-soft-pattern">
    <header class="sticky top-0 z-30 border-b border-slate-200/70 bg-white/90 backdrop-blur">
      <div class="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <AppLogo compact />
        <div class="flex min-w-0 items-center gap-3">
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-extrabold text-emerald-800"
          >
            {{ studentInitials }}
          </span>
          <div class="min-w-0">
            <p class="truncate text-sm font-extrabold text-slate-900">{{ student.name }}</p>
            <p class="truncate text-[11px] font-medium text-slate-500">
              {{ student.matric }} · {{ student.className }} · {{ config.kod }}
            </p>
          </div>
        </div>

        <div class="ml-auto flex items-center gap-2">
          <span
            class="hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide ring-1 sm:inline-flex"
            :class="isExam ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-emerald-50 text-emerald-800 ring-emerald-200'"
          >
            <component :is="isExam ? LockKeyhole : Eye" class="h-3.5 w-3.5" />
            {{ isExam ? 'Peperiksaan' : 'Latihan' }}
          </span>
          <span
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold tabular-nums ring-1"
            :class="[overallTone, overallSeconds <= 120 ? 'animate-pulse' : '']"
            :title="'Baki masa keseluruhan'"
          >
            <Clock class="h-3.5 w-3.5" />
            <span class="hidden sm:inline">Baki</span>
            {{ formatClock(overallSeconds) }}
          </span>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      <div :class="isExam ? 'grid items-start gap-6 lg:grid-cols-[1fr_268px]' : 'mx-auto max-w-3xl'">
        <section class="card overflow-hidden">
          <!-- Question header -->
          <div class="border-b border-slate-100 px-5 py-4 sm:px-7 sm:py-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-2.5">
                <span class="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">
                  Soalan {{ viewPos + 1 }} / {{ total }}
                </span>
                <span
                  v-if="isReviewing"
                  class="badge bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                >
                  <Eye class="h-3 w-3" />
                  Semakan
                </span>
                <span
                  v-else-if="isExam && viewLocked"
                  class="badge bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                >
                  <Lock class="h-3 w-3" />
                  Dikunci
                </span>
              </div>

              <div class="flex items-center gap-2">
                <span
                  v-if="!isExam"
                  class="rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-bold tabular-nums text-slate-600 ring-1 ring-slate-200"
                >
                  Markah {{ formatScore(practiceScore) }} / {{ TOTAL_MARKS }}
                </span>
                <span
                  class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums ring-1"
                  :class="questionTimerTone"
                >
                  <Timer class="h-3 w-3" />
                  {{ questionTimerLabel }}
                </span>
              </div>
            </div>

            <div class="mt-3.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-700 transition-all duration-300"
                :style="{ width: `${progressPercent}%` }"
              ></div>
            </div>
          </div>

          <!-- Question body -->
          <div class="px-5 py-6 sm:px-7 sm:py-7">
            <div v-if="isReviewing" class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-sky-800 ring-1 ring-sky-100">
              <span class="flex items-center gap-2">
                <Eye class="h-3.5 w-3.5" />
                Anda sedang menyemak soalan yang telah dikunci.
              </span>
              <button type="button" class="font-bold text-sky-900 underline decoration-sky-300 underline-offset-2 hover:text-sky-950" @click="returnToCurrent">
                Kembali ke soalan semasa
              </button>
            </div>

            <p class="text-xs font-semibold uppercase tracking-wide text-slate-400">Soalan</p>
            <h2
              v-if="viewQuestion"
              class="mt-2 font-arabic text-2xl leading-[2] text-slate-900 sm:text-[28px]"
              dir="auto"
            >
              {{ viewQuestion.q }}
            </h2>

            <div class="mt-6 space-y-2.5" role="group" aria-label="Pilihan jawapan">
              <button
                v-for="option in viewOptions"
                :key="option.originalIndex"
                type="button"
                :class="optionClasses(option.originalIndex)"
                :disabled="finishing || submitting || viewLocked || isReviewing"
                :aria-pressed="viewSelected === option.originalIndex"
                dir="rtl"
                @click="chooseOption(option.originalIndex)"
              >
                <span
                  class="mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-sm font-bold transition"
                  :class="optionBadgeClasses(option.originalIndex)"
                >
                  {{ OPTION_LETTERS[option.originalIndex] || option.originalIndex + 1 }}
                </span>
                <span class="flex-1 font-arabic text-xl leading-[1.9] sm:text-[22px]" dir="auto">
                  {{ option.text }}
                </span>
              </button>
            </div>

            <!-- Practice feedback -->
            <Transition name="fade">
              <div
                v-if="feedback"
                class="mt-5 flex items-start gap-3 rounded-2xl border p-4 sm:p-5"
                :class="feedback.tone"
                role="status"
              >
                <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full" :class="feedback.iconWrap">
                  <component :is="feedback.icon" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-bold" :class="feedback.title">{{ feedback.titleText }}</p>
                  <p class="mt-1 text-sm leading-relaxed text-slate-600" dir="auto">{{ feedback.text }}</p>
                </div>
              </div>
            </Transition>

            <!-- Exam locked notice -->
            <div
              v-if="isExam && viewLocked && !isReviewing"
              class="mt-5 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600"
            >
              <Lock class="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <p class="leading-relaxed">
                Jawapan untuk soalan ini telah dikunci. Semak jawapan anda sebelum menghantar keseluruhan ujian.
              </p>
            </div>

            <!-- Actions -->
            <div class="mt-6 flex flex-wrap items-center justify-between gap-3">
              <p v-if="isExam && !viewLocked && !isReviewing" class="flex items-center gap-1.5 text-xs text-slate-400">
                <Clock class="h-3.5 w-3.5" />
                {{ currentPos === total - 1 ? 'Semak jawapan anda sebelum menghantar.' : 'Jawapan akan dikunci apabila anda menekan Seterusnya.' }}
              </p>
              <p v-else-if="!isExam && !viewLocked" class="flex items-center gap-1.5 text-xs text-slate-400">
                <Clock class="h-3.5 w-3.5" />
                Pilih satu jawapan sebelum masa tamat.
              </p>
              <p v-else class="text-xs text-slate-400"></p>

              <div class="flex items-center gap-2">
                <button
                  v-if="isReviewing"
                  type="button"
                  class="btn-secondary"
                  @click="returnToCurrent"
                >
                  <ArrowLeft class="h-4 w-4" />
                  Kembali ke soalan semasa
                </button>
                <button
                  v-else-if="!isExam && !viewLocked"
                  type="button"
                  class="btn-primary opacity-60"
                  disabled
                >
                  Seterusnya
                  <ArrowRight class="h-4 w-4" />
                </button>
                <button
                  v-else-if="isExam && currentPos === total - 1"
                  type="button"
                  class="btn-primary"
                  :disabled="finishing || submitting"
                  @click="requestSubmit"
                >
                  Hantar Jawapan
                  <ShieldCheck class="h-4 w-4" />
                </button>
                <button
                  v-else
                  type="button"
                  class="btn-primary"
                  :disabled="finishing || submitting || (!isExam && !viewLocked)"
                  @click="goNext"
                >
                  <template v-if="!isExam && currentPos === total - 1">
                    Hantar &amp; Lihat Keputusan
                    <CheckCircle2 class="h-4 w-4" />
                  </template>
                  <template v-else>
                    Seterusnya
                    <ArrowRight class="h-4 w-4" />
                  </template>
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Exam sidebar -->
        <aside v-if="isExam" class="space-y-4 lg:sticky lg:top-24">
          <div class="card p-5">
            <div class="flex items-center justify-between">
              <h3 class="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ListChecks class="h-4 w-4 text-emerald-700" />
                Navigasi Soalan
              </h3>
              <span class="text-xs font-semibold tabular-nums text-slate-500">{{ lockedCount }}/{{ total }}</span>
            </div>

            <div class="mt-4 grid grid-cols-5 gap-2">
              <button
                v-for="(qid, pos) in order"
                :key="qid"
                type="button"
                :class="paletteClasses(pos)"
                :disabled="paletteDisabled(pos)"
                :aria-label="`Soalan ${pos + 1}`"
                @click="goToPosition(pos)"
              >
                {{ pos + 1 }}
              </button>
            </div>

            <div class="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
              <span class="inline-flex items-center gap-1.5">
                <span class="h-2.5 w-2.5 rounded-sm border-2 border-emerald-600 bg-white"></span> Semasa
              </span>
              <span class="inline-flex items-center gap-1.5">
                <span class="h-2.5 w-2.5 rounded-sm bg-emerald-600"></span> Dikunci
              </span>
              <span class="inline-flex items-center gap-1.5">
                <span class="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-slate-50"></span> Belum
              </span>
            </div>

            <div class="mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600 ring-1 ring-slate-100">
              Dijawab: <strong class="font-bold text-slate-900">{{ answeredCount }}</strong> / {{ total }}
              <span v-if="unansweredCount > 0"> · {{ unansweredCount }} belum dijawab</span>
            </div>

            <button
              type="button"
              class="btn-primary mt-4 w-full"
              :disabled="finishing || submitting"
              @click="requestSubmit"
            >
              <ShieldCheck class="h-4 w-4" />
              Hantar Jawapan
            </button>
            <p class="mt-2.5 text-center text-[11px] leading-relaxed text-slate-400">
              Markah akan dikira oleh pelayan.
            </p>
          </div>

          <div class="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4 text-xs leading-relaxed text-emerald-900">
            <p class="flex items-start gap-2">
              <ShieldCheck class="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>Jawapan yang dikunci tidak boleh diubah. Semak semula melalui navigasi sebelum menghantar.</span>
            </p>
          </div>
        </aside>
      </div>
    </main>

    <!-- Confirm submit modal -->
    <AppModal
      :open="showConfirm"
      title="Hantar jawapan ujian?"
      subtitle="Pastikan semua jawapan anda telah disemak."
      max-width="max-w-md"
      @close="cancelSubmit"
    >
      <div class="space-y-3 text-sm leading-relaxed text-slate-600">
        <div class="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-100">
          <span>Dijawab</span>
          <span class="font-bold text-slate-900">{{ answeredCount }} / {{ total }}</span>
        </div>
        <p v-if="unansweredCount > 0" class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
          <Clock class="mt-0.5 h-4 w-4 shrink-0" />
          <span><strong class="font-bold">{{ unansweredCount }} soalan</strong> belum dijawab dan akan dikira salah.</span>
        </p>
        <p v-else class="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
          <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" />
          <span>Semua soalan telah dijawab.</span>
        </p>
        <p class="flex items-start gap-2 text-xs text-slate-500">
          <XCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Selepas dihantar, jawapan tidak boleh diubah. Markah akan dikira dan disahkan oleh pelayan.
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="finishing || submitting" @click="cancelSubmit">
          Batal
        </button>
        <button type="button" class="btn-primary" :disabled="finishing || submitting" @click="confirmSubmit">
          <ShieldCheck class="h-4 w-4" />
          Hantar Sekarang
        </button>
      </template>
    </AppModal>
  </div>
</template>
