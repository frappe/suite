<script setup lang="ts">
import type { ShapeLookup } from '../canvas/binding'
import { useDrawingDocument } from '../canvas/drawingDocument'
import { shapeLabel } from '../canvas/labels'
import { isImage, isLine, type Shape } from '../canvas/selection'
import CanvasShape from './CanvasShape.vue'

defineProps<{
  shapes: readonly { shape: Shape; index: number }[]
  total: number
  selected: ReadonlySet<string>
  erasing: ReadonlySet<string>
  editingId: string | undefined
  dark: boolean
  scale: number
  shapeOf?: ShapeLookup
}>()
const drawing = useDrawingDocument()
</script>

<template>
  <g
    v-for="{ shape, index } in shapes"
    :key="shape.id"
    :data-shape-id="shape.id"
    role="option"
    :aria-label="shapeLabel(shape)"
    :aria-posinset="index + 1"
    :aria-setsize="total"
    :aria-selected="selected.has(shape.id)"
    :class="{ 'will-erase': erasing.has(shape.id) }"
  >
    <CanvasShape
      :shape="shape"
      :dark="dark"
      :editing="editingId === shape.id"
      :arrow-scale="isLine(shape) ? scale : 1"
      :shape-of="shapeOf"
      :picture-url="!isLine(shape) && isImage(shape) ? drawing.pictureUrl(shape.src) : ''"
    />
  </g>
</template>
