<template>
  <fieldset :disabled="locked" class="locked-actions contents">
    <slot />
  </fieldset>
</template>

<script setup lang="ts">
defineProps<{ locked?: boolean }>()
</script>

<style scoped>
.locked-actions:disabled :deep(button) {
  @apply text-ink-gray-4 pointer-events-none bg-transparent;
}

.locked-actions:disabled :deep(button .icon) {
  color: inherit;
}
</style>
