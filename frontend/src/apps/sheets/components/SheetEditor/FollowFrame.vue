<template>
  <div class="sn-follow peer-colour" :style="colourStyle(colour)" data-following />
</template>

<script setup lang="ts">
import '@/platform/collab/peers.css'

import { colourStyle, type PeerColour } from '@/platform/collab/colours'

defineProps<{ colour: PeerColour }>()
</script>

<style scoped>
.sn-follow {
  box-shadow: inset 0 0 0 2px var(--peer-solid);
  inset: 0;
  pointer-events: none;
  position: absolute;
  z-index: var(--sn-z-grid-follow);
}
</style>
