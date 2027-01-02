<template>
  <div
    :style="handleStyles"
    @mousedown="(e) => cornerRadius?.startRound(props.corner, e)"
    @mouseenter="cornerRadius?.setHovered(activeElement?.id)"
    @mouseleave="cornerRadius?.setHovered(null)"
  ></div>
</template>
<script setup lang="ts">
import { computed, inject, type CSSProperties, type Ref } from 'vue'

import { activeElement } from '@/apps/slides/stores/element'
import { slideBounds } from '@/apps/slides/stores/slide'
import { getHandleBaseStyles } from '@/apps/slides/utils/constants'

type CornerKey = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

interface CornerRadiusController {
  startRound: (corner: CornerKey, e: MouseEvent) => void
  setHovered: (id: string | number | null | undefined) => void
  maxRadius: Ref<number>
}

const props = defineProps<{
  corner: CornerKey
}>()

const HANDLE_SIZE = 8
const MIN_INSET = 14

const EDGES: Record<CornerKey, { hEdge: 'left' | 'right'; vEdge: 'top' | 'bottom' }> = {
  'top-left': { hEdge: 'left', vEdge: 'top' },
  'top-right': { hEdge: 'right', vEdge: 'top' },
  'bottom-left': { hEdge: 'left', vEdge: 'bottom' },
  'bottom-right': { hEdge: 'right', vEdge: 'bottom' },
}

const cornerRadius = inject<CornerRadiusController>('cornerRadius')

const displayInset = computed(() => {
  const radius = activeElement.value?.borderRadius ?? 0
  const minInset = MIN_INSET / (slideBounds.scale || 1)
  return Math.min(Math.max(radius, minInset), cornerRadius?.maxRadius.value ?? 0)
})

const handleStyles = computed<CSSProperties>(() => {
  const scale = slideBounds.scale || 1
  const size = HANDLE_SIZE / scale
  const offset = `${displayInset.value - size / 2}px`
  const edge = EDGES[props.corner]
  return {
    ...getHandleBaseStyles(scale),
    borderRadius: '50%',
    opacity: 0.75,
    cursor: 'grab',
    width: `${size}px`,
    height: `${size}px`,
    [edge.hEdge]: offset,
    [edge.vEdge]: offset,
  }
})
</script>
