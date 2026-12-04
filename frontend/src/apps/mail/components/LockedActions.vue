<template>
  <!-- A disabled fieldset disables every button inside it, whatever component draws it. -->
  <fieldset :disabled="locked" class="locked-actions contents">
    <slot />
  </fieldset>
</template>

<script setup lang="ts">
// Actions that show but can't be used while a job changes their conversation
// (suite/mail/conversation_actions.py).
defineProps<{ locked?: boolean }>()
</script>

<style scoped>
/* frappe-ui Button's own disabled look, which follows its prop and not the fieldset. */
.locked-actions:disabled :deep(button) {
  @apply text-ink-gray-4 pointer-events-none bg-transparent;
}

/* Mail's icons set their own colour (styles.css), so they follow the button's here. */
.locked-actions:disabled :deep(button .icon) {
  color: inherit;
}
</style>
