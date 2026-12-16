<script setup lang="ts">
import '@/platform/collab/peers.css'

import { computed } from 'vue'

import { colourStyle } from '@/platform/collab/colours'

import type { PeerOnCanvas } from '../canvas/drawingDocument'
import { bounds, type Shape } from '../canvas/selection'
import type { PeerBoxDraft, PeerFreedrawDraft, PeerLineDraft } from '../collab/presence'

const props = defineProps<{
  peers: readonly PeerOnCanvas[]
  shapes: readonly Shape[]
  scale: number
}>()

const OUTLINE_GAP = 4
const LABEL_OFFSET = 14
const ARROW_HEAD_LENGTH = 10
const ARROW_HEAD_ANGLE = Math.PI / 6

function diamondDraftPath(draft: PeerBoxDraft): string {
  const cx = draft.x + draft.width / 2
  const cy = draft.y + draft.height / 2
  return `M ${cx} ${draft.y} L ${draft.x + draft.width} ${cy} L ${cx} ${draft.y + draft.height} L ${draft.x} ${cy} Z`
}

function lineDraftPath(draft: PeerLineDraft): string {
  return `M ${draft.start.x} ${draft.start.y} L ${draft.end.x} ${draft.end.y}`
}

function arrowDraftPath(draft: PeerLineDraft, scale: number): string {
  const dx = draft.end.x - draft.start.x
  const dy = draft.end.y - draft.start.y
  const length = Math.hypot(dx, dy)
  const base = lineDraftPath(draft)
  if (length < 1e-3) return base
  const angle = Math.atan2(dy, dx)
  const head = ARROW_HEAD_LENGTH / scale
  const leftX = draft.end.x - head * Math.cos(angle - ARROW_HEAD_ANGLE)
  const leftY = draft.end.y - head * Math.sin(angle - ARROW_HEAD_ANGLE)
  const rightX = draft.end.x - head * Math.cos(angle + ARROW_HEAD_ANGLE)
  const rightY = draft.end.y - head * Math.sin(angle + ARROW_HEAD_ANGLE)
  return `${base} M ${leftX} ${leftY} L ${draft.end.x} ${draft.end.y} L ${rightX} ${rightY}`
}

function freedrawDraftPath(draft: PeerFreedrawDraft): string {
  const [first, ...rest] = draft.points
  if (!first) return ''
  if (!rest.length) return `M ${first.x} ${first.y} L ${first.x + 0.1} ${first.y}`
  return `M ${first.x} ${first.y} ${rest.map((point) => `L ${point.x} ${point.y}`).join(' ')}`
}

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
        v-if="peer.draft?.kind === 'rectangle'"
        class="peer-draft"
        :x="peer.draft.x"
        :y="peer.draft.y"
        :width="peer.draft.width"
        :height="peer.draft.height"
        :rx="peer.draft.cornerRadius ?? 0"
        :ry="peer.draft.cornerRadius ?? 0"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <ellipse
        v-else-if="peer.draft?.kind === 'ellipse'"
        class="peer-draft"
        :cx="peer.draft.x + peer.draft.width / 2"
        :cy="peer.draft.y + peer.draft.height / 2"
        :rx="peer.draft.width / 2"
        :ry="peer.draft.height / 2"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="peer.draft?.kind === 'diamond'"
        class="peer-draft"
        :d="diamondDraftPath(peer.draft)"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="peer.draft?.kind === 'line'"
        class="peer-draft"
        :d="lineDraftPath(peer.draft)"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="peer.draft?.kind === 'arrow'"
        class="peer-draft"
        :d="arrowDraftPath(peer.draft, scale)"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="peer.draft?.kind === 'freedraw'"
        class="peer-draft peer-draft-freedraw"
        :d="freedrawDraftPath(peer.draft)"
        :stroke-width="peer.draft.strokeWidth ?? 3"
        :data-peer-draft="peer.pid"
      />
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

.peer-draft {
  fill: none;
  stroke: var(--peer-solid);
  stroke-dasharray: 6 4;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.8;
}

.peer-draft-freedraw {
  stroke-dasharray: none;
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
