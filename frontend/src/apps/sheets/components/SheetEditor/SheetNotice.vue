<template>
  <p
    class="flex shrink-0 items-center gap-1.5 border-b border-outline-gray-1 bg-surface-gray-1 px-3 py-1.5 text-p-sm text-ink-gray-6"
    role="status"
  >
    <span :class="[icon, 'size-3.5 shrink-0']" aria-hidden="true" />
    <slot />
  </p>
</template>

<script setup lang="ts">
defineProps<{ icon: string }>()
</script>
