<script setup>
import { watch, onBeforeUnmount } from 'vue';
import { X } from '@lucide/vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  maxWidth: { type: String, default: 'max-w-lg' }
});
const emit = defineEmits(['close']);

function handleKey(event) {
  if (event.key === 'Escape' && props.open) emit('close');
}

watch(
  () => props.open,
  (open) => {
    if (typeof document === 'undefined') return;
    if (open) {
      window.addEventListener('keydown', handleKey);
      document.body.style.overflow = 'hidden';
    } else {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    }
  }
);

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return;
  window.removeEventListener('keydown', handleKey);
  document.body.style.overflow = '';
});
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-sm sm:items-center"
        @click.self="emit('close')"
      >
        <div
          class="w-full overflow-hidden rounded-2xl bg-white shadow-2xl"
          :class="maxWidth"
          role="dialog"
          aria-modal="true"
        >
          <div class="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
            <div>
              <h3 class="text-base font-bold text-slate-900">{{ title }}</h3>
              <p v-if="subtitle" class="mt-1 text-sm text-slate-500">{{ subtitle }}</p>
            </div>
            <button type="button" class="btn-icon" aria-label="Tutup" @click="emit('close')">
              <X class="h-4 w-4" />
            </button>
          </div>
          <div class="max-h-[70vh] overflow-y-auto px-5 py-4">
            <slot />
          </div>
          <div
            v-if="$slots.footer"
            class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3"
          >
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
