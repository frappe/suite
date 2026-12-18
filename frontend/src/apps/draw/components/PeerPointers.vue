<script setup lang="ts">
import '@/platform/collab/peers.css'

import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'

import { colourStyle } from '@/platform/collab/colours'

import type { PeerOnCanvas } from '../canvas/drawingDocument'
import { freeDrawPath, isClosedFreeDraw, strokeStyle } from '../canvas/scene'
import { bounds, type Shape } from '../canvas/selection'
import type { PeerBoxDraft, PeerDraft, PeerFreedrawDraft, PeerLineDraft } from '../collab/presence'
import PeerLaserTrail from './PeerLaserTrail.vue'

const props = defineProps<{
  peers: readonly PeerOnCanvas[]
  shapes: readonly Shape[]
  scale: number
  paintColor: (colour: string | undefined, usage?: 'ink' | 'fill') => string | undefined
}>()

const FINISHING_MS = 1500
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

function freedrawStyle(draft: PeerFreedrawDraft) {
  return {
    ...strokeStyle(draft, props.paintColor),
    fill: isClosedFreeDraw(draft) ? (props.paintColor(draft.fill, 'fill') ?? 'none') : 'none',
  }
}

const finishing = shallowRef(new Map<number, PeerFreedrawDraft>())
const finishingTimers = new Map<number, ReturnType<typeof setTimeout>>()

function stopFinishing(pid: number) {
  clearTimeout(finishingTimers.get(pid))
  finishingTimers.delete(pid)
  if (!finishing.value.has(pid)) return
  const next = new Map(finishing.value)
  next.delete(pid)
  finishing.value = next
}

watch(
  () => props.peers,
  (peers, previous) => {
    const drafts = new Map(peers.map((peer) => [peer.pid, peer.draft]))
    for (const pid of finishing.value.keys()) {
      if (drafts.get(pid)) stopFinishing(pid)
    }
    for (const peer of previous ?? []) {
      const ended = peer.draft
      if (ended?.kind !== 'freedraw' || !ended.done || !ended.id || drafts.get(peer.pid)) continue
      stopFinishing(peer.pid)
      finishing.value = new Map(finishing.value).set(peer.pid, ended)
      finishingTimers.set(
        peer.pid,
        setTimeout(() => stopFinishing(peer.pid), FINISHING_MS),
      )
    }
  },
)

onBeforeUnmount(() => {
  for (const timer of finishingTimers.values()) clearTimeout(timer)
})

function drawnDraft(peer: PeerOnCanvas, byId: ReadonlyMap<string, Shape>): PeerDraft | null {
  const draft = peer.draft ?? finishing.value.get(peer.pid) ?? null
  if (draft?.kind === 'freedraw' && draft.id && byId.has(draft.id)) return null
  return draft
}

const shapesById = computed(() => new Map(props.shapes.map((shape) => [shape.id, shape])))
const shown = computed(() => {
  return props.peers.map((peer) => {
    const selected = peer.selection.flatMap((id) => shapesById.value.get(id) ?? [])
    const box = selected.length ? bounds(selected) : undefined
    return {
      peer,
      draft: drawnDraft(peer, shapesById.value),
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
    <g
      v-for="{ peer, draft, style, outline } in shown"
      :key="peer.pid"
      class="peer-colour"
      :style="style"
    >
      <rect
        v-if="draft?.kind === 'rectangle'"
        class="peer-draft"
        :x="draft.x"
        :y="draft.y"
        :width="draft.width"
        :height="draft.height"
        :rx="draft.cornerRadius ?? 0"
        :ry="draft.cornerRadius ?? 0"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <ellipse
        v-else-if="draft?.kind === 'ellipse'"
        class="peer-draft"
        :cx="draft.x + draft.width / 2"
        :cy="draft.y + draft.height / 2"
        :rx="draft.width / 2"
        :ry="draft.height / 2"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="draft?.kind === 'diamond'"
        class="peer-draft"
        :d="diamondDraftPath(draft)"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="draft?.kind === 'line'"
        class="peer-draft"
        :d="lineDraftPath(draft)"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="draft?.kind === 'arrow'"
        class="peer-draft"
        :d="arrowDraftPath(draft, scale)"
        :stroke-width="2 / scale"
        :data-peer-draft="peer.pid"
      />
      <path
        v-else-if="draft?.kind === 'freedraw'"
        class="peer-draft peer-draft-freedraw"
        :d="freeDrawPath(draft)"
        :style="freedrawStyle(draft)"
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
      <PeerLaserTrail :laser="peer.laser" :scale="scale" :data-peer-laser="peer.pid" />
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
  vector-effect: non-scaling-stroke;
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
