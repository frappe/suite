<script setup lang="ts">
import '@/platform/collab/peers.css'

import { computed } from 'vue'

import { colourStyle } from '@/platform/collab/colours'

import type { PeerOnCanvas } from '../canvas/drawingDocument'
import { bounds, type Shape } from '../canvas/selection'

const props = defineProps<{
  peers: readonly PeerOnCanvas[]
  shapes: readonly Shape[]
  scale: number
}>()

const OUTLINE_GAP = 4
const LABEL_OFFSET = 14

const shown = computed(() => {
  const byId = new Map(props.shapes.map((shape) => [shape.id, shape]))
  return props.peers.map((peer) => {
    const selected = peer.selection.flatMap((id) => byId.get(id) ?? [])
    const box = selected.length ? bounds(selected) : undefined
    return {
      peer,
      style: peer.colour ? colourStyle(peer.colour) : {},
      outline: box && {
        x: box.x - OUTLINE_GAP / props.scale,
        y: box.y - OUTLINE_GAP / props.scale,
        width: box.width + (OUTLINE_GAP * 2) / props.scale,
        height: box.height + (OUTLINE_GAP * 2) / props.scale,
      },
    }
  })
})
</script>

<template>
  <g class="peer-pointers" aria-hidden="true">
    <g v-for="{ peer, style, outline } in shown" :key="peer.pid" class="peer-colour" :style="style">
      <rect
        v-if="outline"
        class="peer-outline"
        :x="outline.x"
        :y="outline.y"
        :width="outline.width"
        :height="outline.height"
        :stroke-width="1.5 / scale"
        :data-peer-outline="peer.pid"
      />
      <g
        v-if="peer.pointer"
        :transform="`translate(${peer.pointer.x} ${peer.pointer.y}) scale(${1 / scale})`"
        :data-peer-pointer="peer.pid"
      >
        <path class="peer-arrow" d="M0 0 L0 15 L4 11 L7 18 L9.5 17 L6.5 10 L12 10 Z" />
        <text class="peer-name" :x="LABEL_OFFSET" :y="LABEL_OFFSET + 8">{{ peer.name }}</text>
      </g>
    </g>
  </g>
</template>

<style scoped>
.peer-pointers {
  pointer-events: none;
}

.peer-outline {
  fill: none;
  stroke: var(--peer-solid);
  stroke-dasharray: 4 3;
}

.peer-arrow {
  fill: var(--peer-solid);
  stroke: white;
  stroke-width: 1;
}

.peer-name {
  fill: var(--peer-solid);
  font-size: 12px;
  font-weight: 500;
  paint-order: stroke;
  stroke: var(--surface-base, white);
  stroke-width: 3px;
}
</style>
