<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from 'vue'

import { screenToWorld, type Point, type Viewport } from '../canvas/geometry'
import { sceneBounds, type Shape } from '../canvas/selection'
import MinimapShapes from './MinimapShapes.vue'

const props = defineProps<{
  shapes: Shape[]
  viewport: Viewport
  canvasSize: Point
}>()
const emit = defineEmits<{ panTo: [point: Point] }>()
const svg = ref<SVGSVGElement>()

const width = 160
const height = 96
const visible = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | undefined
let anchor: { x: number; y: number; width: number; height: number } | undefined
let anchorScale = props.viewport.scale
const viewportBounds = computed(() => {
  const topLeft = screenToWorld({ x: 0, y: 0 }, props.viewport)
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: props.canvasSize.x / props.viewport.scale,
    height: props.canvasSize.y / props.viewport.scale,
  }
})
watch(viewportBounds, (current) => {
  if (current.width <= 0 || current.height <= 0) return
  if (!anchor) {
    anchor = { ...current }
    anchorScale = props.viewport.scale
    return
  }
  const overlapWidth = Math.max(
    0,
    Math.min(anchor.x + anchor.width, current.x + current.width) - Math.max(anchor.x, current.x),
  )
  const overlapHeight = Math.max(
    0,
    Math.min(anchor.y + anchor.height, current.y + current.height) - Math.max(anchor.y, current.y),
  )
  const zoomChanged = Math.abs(props.viewport.scale - anchorScale) > 0.3
  if (!zoomChanged && overlapWidth * overlapHeight >= (current.width * current.height) / 2) return
  anchor = { ...current }
  anchorScale = props.viewport.scale
  visible.value = true
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    visible.value = false
  }, 3000)
})
watch(
  () => [props.canvasSize.x, props.canvasSize.y],
  () => {
    anchor = undefined
    visible.value = false
    clearTimeout(hideTimer)
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => clearTimeout(hideTimer))

const drawingBounds = computed(() => sceneBounds(props.shapes))
const viewBox = computed(() => {
  const scene = drawingBounds.value ?? viewportBounds.value
  const view = viewportBounds.value
  const x = Math.min(scene.x, view.x)
  const y = Math.min(scene.y, view.y)
  const content = {
    x,
    y,
    width: Math.max(scene.x + scene.width, view.x + view.width) - x,
    height: Math.max(scene.y + scene.height, view.y + view.height) - y,
  }
  const paddedWidth = Math.max(content.width * 1.16, 64)
  const paddedHeight = Math.max(content.height * 1.16, (64 * height) / width)
  const scale = Math.max(paddedWidth / width, paddedHeight / height)
  const boxWidth = width * scale
  const boxHeight = height * scale
  return {
    x: content.x + (content.width - boxWidth) / 2,
    y: content.y + (content.height - boxHeight) / 2,
    width: boxWidth,
    height: boxHeight,
  }
})
const viewBoxValue = computed(() => {
  const box = viewBox.value
  return `${box.x} ${box.y} ${box.width} ${box.height}`
})
const worldPerPixel = computed(() => viewBox.value.width / width)
const shownShapes = shallowRef(props.shapes)
const shownArrowScale = ref(1 / worldPerPixel.value)
watchEffect(() => {
  if (!visible.value) return
  shownShapes.value = props.shapes
  shownArrowScale.value = 1 / worldPerPixel.value
})
function navigateTo(event: MouseEvent) {
  const matrix = svg.value?.getScreenCTM()
  if (!matrix) return
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  emit('panTo', { x: point.x, y: point.y })
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    visible.value = false
  }, 3000)
}
</script>

<template>
  <Transition name="minimap-reveal">
    <svg
      v-show="visible"
      ref="svg"
      class="canvas-minimap"
      :viewBox="viewBoxValue"
      role="img"
      :aria-label="__('Drawing overview. Click to move the viewport.')"
      @click.stop="navigateTo"
    >
      <MinimapShapes :shapes="shownShapes" :arrow-scale="shownArrowScale" />
      <rect
        class="minimap-viewport"
        :x="viewportBounds.x"
        :y="viewportBounds.y"
        :width="viewportBounds.width"
        :height="viewportBounds.height"
      />
    </svg>
  </Transition>
</template>

<style scoped>
.canvas-minimap {
  display: block;
  position: absolute;
  left: 0;
  bottom: calc(100% + 12px);
  width: min(160px, calc(100vw - 32px));
  height: 96px;
  overflow: hidden;
  border: 1px solid var(--outline-elevation-2);
  border-radius: 12px;
  background: var(--draw-paper, var(--surface-base));
  box-shadow: var(--shadow-2xl);
  cursor: crosshair;
  touch-action: manipulation;
}
.minimap-viewport {
  fill: color-mix(in srgb, var(--ink-blue-5) 10%, transparent);
  stroke: var(--ink-blue-5);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
.minimap-reveal-enter-active,
.minimap-reveal-leave-active {
  transition: opacity 120ms ease-out;
}
.minimap-reveal-enter-from,
.minimap-reveal-leave-to {
  opacity: 0;
}
.minimap-reveal-enter-to,
.minimap-reveal-leave-from {
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .minimap-reveal-enter-active,
  .minimap-reveal-leave-active {
    transition: none;
  }
}
</style>
