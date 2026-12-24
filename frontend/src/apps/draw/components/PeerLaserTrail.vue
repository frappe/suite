<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'

import type { PeerLaser } from '../collab/presence'
import LaserTrail from './LaserTrail.vue'

const props = defineProps<{
  laser: PeerLaser | null
  scale: number
}>()

const ARRIVAL_SPREAD_MS = 50

const trail = useTemplateRef('trail')
let fed: { id: string; end: number; time: number } | undefined

function feed() {
  const laser = props.laser
  if (!laser || !trail.value) return
  const now = performance.now()
  const sameStroke = fed?.id === laser.id
  const start = fed && sameStroke ? Math.max(0, fed.end - laser.from) : 0
  const fresh = laser.points.slice(start)
  if (!fresh.length) return
  const since = fed && sameStroke ? Math.max(fed.time, now - ARRIVAL_SPREAD_MS) : now
  fresh.forEach((point, index) => {
    const time = since + ((now - since) * (index + 1)) / fresh.length
    trail.value?.add(point, !sameStroke && index === 0, time)
  })
  fed = { id: laser.id, end: laser.from + laser.points.length, time: now }
}

watch(() => props.laser, feed)
onMounted(feed)
</script>

<template>
  <LaserTrail ref="trail" :scale="scale" color="var(--peer-solid, var(--ink-red-5))" />
</template>
