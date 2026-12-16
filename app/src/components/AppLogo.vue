<script setup>
import { BookOpenCheck } from '@lucide/vue';

defineProps({
  dark: { type: Boolean, default: false },
  compact: { type: Boolean, default: false }
});
</script>

<template>
  <div class="flex items-center gap-3">
    <span
      class="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-lg shadow-emerald-900/20"
    >
      <BookOpenCheck class="h-5 w-5" />
      <span
        class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2"
        :class="dark ? 'ring-emerald-950' : 'ring-white'"
      ></span>
    </span>
    <div v-if="!compact" class="leading-tight">
      <p class="text-sm font-extrabold tracking-tight" :class="dark ? 'text-white' : 'text-slate-900'">Ujian DTP</p>
      <p class="text-[11px] font-medium" :class="dark ? 'text-emerald-100/80' : 'text-slate-500'">
        Ulum Quran · Sistem Penilaian
      </p>
    </div>
  </div>
</template>
