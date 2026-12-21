<template>
  <component :is="as" :class="`sn-floating--${kind}`">
    <slot />
  </component>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ kind?: 'panel' | 'card' | 'popup' | 'side'; as?: string }>(), {
  kind: 'panel',
  as: 'div',
})
</script>

<style scoped>
.sn-floating--panel,
.sn-floating--card,
.sn-floating--popup {
  @apply rounded-6 border border-outline-elevation-2 bg-surface-elevation-2 shadow-2xl;
}
.sn-floating--panel {
  position: fixed;
  z-index: var(--sn-z-panel);
}
.sn-floating--card {
  position: absolute;
  z-index: var(--sn-z-overlay-card);
}
.sn-floating--popup {
  position: absolute;
  z-index: var(--sn-z-menu);
}
.sn-floating--side {
  @apply border-l border-outline-gray-2 bg-surface-base shadow-sm;
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: var(--sn-z-overlay);
}
</style>
