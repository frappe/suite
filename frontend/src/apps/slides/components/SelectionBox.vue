<template>
  <div v-if="activeElementIds.length && !inCropMode" data-selection-box :style="boxStyles">
    <SelectionControls
      v-if="showControls"
      :elementType="activeElement?.shapeType || activeElement?.type"
      :dimensions="selectionBounds"
      :style="{ pointerEvents: 'auto' }"
    />

    <LockBadge v-if="isSelectionLocked" :rotation="selectionRotation" />
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, type CSSProperties } from 'vue'

import LockBadge from '@/apps/slides/components/LockBadge.vue'
import SelectionControls from '@/apps/slides/components/SelectionControls.vue'
import {
  activeElement,
  activeElementIds,
  cropSelectionToFitContent,
  focusElementId,
  isSelectionLocked,
} from '@/apps/slides/stores/element'
import { inCropMode } from '@/apps/slides/stores/imageCrop'
import { interactionOffset, rotationDelta } from '@/apps/slides/stores/interaction'
import { selectionBounds, slideBounds } from '@/apps/slides/stores/slide'
import { lockColor, selectionColor } from '@/apps/slides/utils/constants'

const props = withDefaults(
  defineProps<{
    isDragging?: boolean
  }>(),
  {
    isDragging: false,
  },
)

const showControls = computed(() => {
  return (
    activeElementIds.value.length == 1 &&
    !focusElementId.value &&
    !props.isDragging &&
    !isSelectionLocked.value
  )
})

const isLine = computed(() => activeElement.value?.shapeType == 'line')

const outline = computed(() => {
  if (activeElementIds.value.length != 1) return 'none'

  const scale = slideBounds.scale || 1
  if (isSelectionLocked.value) return `${lockColor} dashed ${1.5 / scale}px`

  if (isLine.value) return 'none'
  return `${selectionColor} solid ${1.5 / scale}px`
})

const isRotatable = computed(() => {
  return ['shape', 'image'].includes(activeElement.value?.type)
})

const selectionRotation = computed(() => {
  if (activeElementIds.value.length != 1 || !isRotatable.value) return 0
  return (activeElement.value.rotation || 0) + rotationDelta.value
})

const boxStyles = computed<CSSProperties>(() => {
  const offsetLeft = interactionOffset.left
  const offsetTop = interactionOffset.top

  const offsetTransform =
    offsetLeft || offsetTop ? `translate(${offsetLeft}px, ${offsetTop}px)` : ''
  const rotateTransform = selectionRotation.value ? `rotate(${selectionRotation.value}deg)` : ''

  return {
    position: 'absolute',
    backgroundColor: activeElementIds.value.length == 1 ? '' : `${selectionColor}25`,
    outline: outline.value,
    outlineOffset: `-${0.75 / (slideBounds.scale || 1)}px`,
    width: `${selectionBounds.width}px`,
    height: `${selectionBounds.height}px`,
    left: `${selectionBounds.left - offsetLeft}px`,
    top: `${selectionBounds.top - offsetTop}px`,
    boxSizing: 'border-box',
    zIndex: 9999,
    pointerEvents: activeElementIds.value.length == 1 ? 'none' : 'auto',
    transform: [offsetTransform, rotateTransform].filter(Boolean).join(' '),
    transformOrigin: 'center center',
  }
})

const handleSelectionChange = (elementIds: Array<string | number>) => {
  if (!elementIds.length) return
  nextTick(() => cropSelectionToFitContent(elementIds))
}

defineExpose({
  handleSelectionChange,
})
</script>
