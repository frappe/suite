<script setup lang="ts">
import { computed } from 'vue'

import type { EndSnap } from '../canvas/end-snapping'
import type { AlignmentGuide, SpacingMarker } from '../canvas/snapping'

const props = defineProps<{
  alignmentGuides: AlignmentGuide[]
  spacingMarkers: SpacingMarker[]
  endSnap?: EndSnap
  scale: number
}>()

const tickSize = computed(() => 5 / props.scale)
const markSize = computed(() => 3 / props.scale)
const spotRadius = computed(() => 4 / props.scale)

function markPath(guide: AlignmentGuide, mark: number): string {
  const x = guide.axis === 'x' ? guide.position : mark
  const y = guide.axis === 'x' ? mark : guide.position
  const size = markSize.value
  return `M ${x - size} ${y - size} L ${x + size} ${y + size} M ${x - size} ${y + size} L ${x + size} ${y - size}`
}
</script>

<template>
  <g class="snap-guides">
    <g v-for="(guide, index) in alignmentGuides" :key="`alignment-${guide.axis}-${index}`">
      <line
        :x1="guide.axis === 'x' ? guide.position : guide.start"
        :y1="guide.axis === 'x' ? guide.start : guide.position"
        :x2="guide.axis === 'x' ? guide.position : guide.end"
        :y2="guide.axis === 'x' ? guide.end : guide.position"
        class="snap-guide-line"
      />
      <path
        v-for="mark in guide.marks"
        :key="`mark-${mark}`"
        :d="markPath(guide, mark)"
        class="snap-guide-line"
      />
    </g>

    <g v-for="(marker, index) in spacingMarkers" :key="`spacing-${marker.axis}-${index}`">
      <line
        :x1="marker.axis === 'x' ? marker.start : marker.cross"
        :y1="marker.axis === 'x' ? marker.cross : marker.start"
        :x2="marker.axis === 'x' ? marker.end : marker.cross"
        :y2="marker.axis === 'x' ? marker.cross : marker.end"
        class="snap-guide-line"
      />
      <line
        :x1="marker.axis === 'x' ? marker.start : marker.cross - tickSize"
        :y1="marker.axis === 'x' ? marker.cross - tickSize : marker.start"
        :x2="marker.axis === 'x' ? marker.start : marker.cross + tickSize"
        :y2="marker.axis === 'x' ? marker.cross + tickSize : marker.start"
        class="snap-guide-line"
      />
      <line
        :x1="marker.axis === 'x' ? marker.end : marker.cross - tickSize"
        :y1="marker.axis === 'x' ? marker.cross - tickSize : marker.end"
        :x2="marker.axis === 'x' ? marker.end : marker.cross + tickSize"
        :y2="marker.axis === 'x' ? marker.cross + tickSize : marker.end"
        class="snap-guide-line"
      />
    </g>

    <circle
      v-if="endSnap"
      :cx="endSnap.point.x"
      :cy="endSnap.point.y"
      :r="spotRadius"
      class="snap-spot"
      data-testid="snap-spot"
      :data-kind="endSnap.kind"
    />
  </g>
</template>

<style scoped>
.snap-guides {
  pointer-events: none;
}

.snap-guide-line {
  fill: none;
  stroke: var(--ink-pink-6);
  stroke-width: 1px;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}

.snap-spot {
  fill: var(--surface-white);
  stroke: var(--ink-pink-6);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
</style>
