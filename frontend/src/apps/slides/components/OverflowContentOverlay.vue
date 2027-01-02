<template>
  <div :class="overlayClasses" />
</template>

<script setup lang="ts">
const overlayClasses = [
  'pointer-events-none absolute -inset-px z-[9998] rounded-4',
  'shadow-[0_0_0_200vmax_var(--overlay-color)]',
  '[--overlay-color:color-mix(in_oklch,var(--surface-gray-1)_60%,transparent)]',
  'dark:[--overlay-color:color-mix(in_oklch,var(--surface-base)_60%,transparent)]',
]
</script>
