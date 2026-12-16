<script setup>
import { CheckCircle2, AlertCircle, Info, X } from '@lucide/vue';
import { toasts, dismissToast } from '../lib/toast';

const styles = {
  success: { box: 'border-emerald-200', icon: CheckCircle2, iconClass: 'text-emerald-600' },
  error: { box: 'border-rose-200', icon: AlertCircle, iconClass: 'text-rose-600' },
  info: { box: 'border-sky-200', icon: Info, iconClass: 'text-sky-600' }
};
</script>

<template>
  <Teleport to="body">
    <div
      class="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6"
    >
      <TransitionGroup name="toast">
        <div
          v-for="item in toasts"
          :key="item.id"
          class="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-white p-3.5 shadow-xl shadow-slate-900/10"
          :class="styles[item.type].box"
          role="status"
        >
          <component :is="styles[item.type].icon" class="mt-0.5 h-5 w-5 shrink-0" :class="styles[item.type].iconClass" />
          <p class="flex-1 text-sm font-medium leading-snug text-slate-700">{{ item.message }}</p>
          <button
            type="button"
            class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Tutup"
            @click="dismissToast(item.id)"
          >
            <X class="h-4 w-4" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
