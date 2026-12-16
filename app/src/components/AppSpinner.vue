<script setup>
import { LoaderCircle } from '@lucide/vue';

defineProps({
  size: { type: String, default: 'h-5 w-5' }
});
</script>

<template>
  <LoaderCircle class="animate-spin" :class="size" aria-hidden="true" />
</template>
