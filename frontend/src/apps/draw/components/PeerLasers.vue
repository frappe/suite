<script setup lang="ts">
import '@/platform/collab/peers.css'

import { colourStyle } from '@/platform/collab/colours'

import type { PeerOnCanvas } from '../canvas/drawingDocument'
import PeerLaserTrail from './PeerLaserTrail.vue'

defineProps<{
  peers: readonly PeerOnCanvas[]
  scale: number
}>()
</script>

<template>
  <g class="peer-lasers" aria-hidden="true">
    <g
      v-for="peer in peers"
      :key="peer.pid"
      class="peer-colour"
      :style="peer.colour ? colourStyle(peer.colour) : {}"
      :data-peer-laser="peer.pid"
    >
      <PeerLaserTrail :laser="peer.laser" :scale="scale" />
    </g>
  </g>
</template>

<style scoped>
.peer-lasers {
  pointer-events: none;
}
</style>
