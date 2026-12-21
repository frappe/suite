<template>
  <component :is="as" :class="['sn-floating', `sn-floating--${kind}`, CHROME[kind]]">
    <slot />
  </component>
</template>

<script setup lang="ts">
type Kind = 'panel' | 'card' | 'popup' | 'side'

withDefaults(defineProps<{ kind?: Kind; as?: string }>(), { kind: 'panel', as: 'div' })

const CARD = 'rounded-6 border border-outline-elevation-2 bg-surface-elevation-2 shadow-2xl'
const CHROME: Record<Kind, string> = {
  panel: CARD,
  card: CARD,
  popup: CARD,
  side: 'border-l border-outline-gray-2 bg-surface-base shadow-sm',
}
</script>

<style scoped>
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
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: var(--sn-z-overlay);
}
</style>
