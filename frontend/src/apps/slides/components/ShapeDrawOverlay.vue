<template>
  <div
    v-if="pendingShapeType"
    :style="overlayStyles"
    @mousedown.prevent="handleMouseDown"
    @mousemove="handleMouseMove"
  />

  <svg v-if="isDrawing && isLine" :style="linePreviewStyles">
    <polyline
      :points="previewPoints"
      fill="none"
      :stroke="`${selectionColor}92`"
      :stroke-width="2 / (slideBounds.scale || 1)"
    />
  </svg>
  <div v-else-if="isDrawing" :style="previewStyles" />
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'

import { useDrawRect } from '@/apps/slides/composables/useDrawRect'
import {
  addShapeElement,
  addTextElement,
  getShapeDefaults,
  pendingShapePreset,
  pendingShapeType,
} from '@/apps/slides/stores/element'
import { bindPreview, getBindableAt, getTargetBox } from '@/apps/slides/stores/interaction'
import { slideBounds } from '@/apps/slides/stores/slide'
import type { ShapeBounds } from '@/apps/slides/types'
import {
  getConnectorEndpoints,
  getLineBox,
  routeConnector,
  snapToPort,
} from '@/apps/slides/utils/connectors'
import { selectionColor } from '@/apps/slides/utils/constants'
import { snapToNearest45 } from '@/apps/slides/utils/resize'

interface Point {
  x: number
  y: number
}

interface DrawRect {
  left: number
  top: number
  width: number
  height: number
}

interface BindRef {
  elementId: string
  anchor: string
}

const { isDrawing, isShiftLocked, drawRect, startPoint, endPoint, startDrawing, cancelDrawing } =
  useDrawRect()

const overlayStyles: CSSProperties = {
  position: 'absolute',
  inset: '0',
  cursor: 'crosshair',
  zIndex: 10000,
}

const MIN_SIZE = 10
const PORT_SNAP_RADIUS = 14

const isConnector = computed(() => pendingShapeType.value === 'connector')
const isLine = computed(() => pendingShapeType.value === 'line' || isConnector.value)

const hoverBind = ref<BindRef | null>(null)
let startBind: BindRef | null = null

const toSlideCoords = (e: MouseEvent): Point => {
  const scale = slideBounds.scale || 1
  return {
    x: (e.clientX - (slideBounds.left ?? 0)) / scale,
    y: (e.clientY - (slideBounds.top ?? 0)) / scale,
  }
}

const findBind = (e: MouseEvent): BindRef | null => {
  if (e.metaKey || e.ctrlKey) return null
  const point = toSlideCoords(e)
  const target = getBindableAt(point, [startBind?.elementId])
  if (!target) return null
  const anchor =
    snapToPort(target.box, point, PORT_SNAP_RADIUS / (slideBounds.scale || 1)) || 'auto'
  return { elementId: target.elementId, anchor }
}

const handleMouseMove = (e: MouseEvent) => {
  if (isConnector.value) hoverBind.value = findBind(e)
}

watch(hoverBind, (bind) => {
  if (isConnector.value) bindPreview.value = bind
})

watch(pendingShapeType, (type) => {
  startBind = null
  hoverBind.value = null
  bindPreview.value = null
  if (!type) pendingShapePreset.value = {}
})

const routeDrawn = (start: Point, end: Point, strokeWidth: number) => {
  const route =
    typeof pendingShapePreset.value.route === 'string' ? pendingShapePreset.value.route : 'straight'
  const connector = { route, start: startBind, end: hoverBind.value }
  const boxFor = (bind: BindRef | null) => bind && getTargetBox(bind.elementId)
  const line = { ...getLineBox(start, end, strokeWidth), strokeWidth, connector }
  const box = routeConnector(line, boxFor(connector.start), boxFor(connector.end))
  return { box, connector }
}

const activeEndPoint = computed(() =>
  isShiftLocked.value && isLine.value ? snapToNearest45(startPoint, endPoint) : endPoint,
)

const previewBorderRadius = computed(() => {
  if (pendingShapeType.value === 'oval') return '50%'
  return '0'
})

const previewClipPath = computed<string | undefined>(() => {
  if (pendingShapeType.value === 'diamond') return 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)'
  if (pendingShapeType.value === 'triangle') return 'polygon(50% 0%, 100% 100%, 0% 100%)'
  if (pendingShapeType.value === 'pentagon')
    return 'polygon(50% 0%, 100% 38%, 81% 100%, 19% 100%, 0% 38%)'
  return undefined
})

const previewPoints = computed(() => {
  let points: Point[] = [startPoint, activeEndPoint.value]
  if (isConnector.value) {
    const { box } = routeDrawn(startPoint, activeEndPoint.value, 1)
    const { start, end } = getConnectorEndpoints({ ...box, strokeWidth: 1 })
    points = box.points
      ? box.points.map((p: Point) => ({ x: box.left + p.x, y: box.top + p.y }))
      : [start, end]
  }
  return points.map((p) => `${p.x},${p.y}`).join(' ')
})

const linePreviewStyles: CSSProperties = {
  position: 'absolute',
  inset: '0',
  width: '100%',
  height: '100%',
  overflow: 'visible',
  zIndex: 10001,
  pointerEvents: 'none',
}

const previewStyles = computed<CSSProperties>(() => {
  const { left, top, width, height } = drawRect

  return {
    position: 'absolute',
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    backgroundColor: `${selectionColor}25`,
    borderRadius: previewBorderRadius.value,
    clipPath: previewClipPath.value,
    boxSizing: 'border-box',
    zIndex: 10001,
    pointerEvents: 'none',
  }
})

const getLineBounds = (start: Point, end: Point) => ({
  x1: start.x,
  y1: start.y,
  x2: end.x,
  y2: end.y,
})

const isLineLongEnough = (start: Point, end: Point) =>
  Math.hypot(end.x - start.x, end.y - start.y) >= MIN_SIZE

const isRectBigEnough = (rect: DrawRect) => rect.width >= MIN_SIZE && rect.height >= MIN_SIZE

const getDefaultBounds = (point: Point): ShapeBounds => {
  const defaults = getShapeDefaults(pendingShapeType.value)
  const width = defaults.width ?? 0
  const height = defaults.height ?? 0
  if (isLine.value) {
    return { x1: point.x - width / 2, y1: point.y, x2: point.x + width / 2, y2: point.y }
  }
  return { left: point.x - width / 2, top: point.y - height / 2, width, height }
}

const addConnector = (start: Point, end: Point) => {
  const strokeWidth = getShapeDefaults('connector').strokeWidth ?? 1
  const { box, connector } = routeDrawn(start, end, strokeWidth)
  const isBound = connector.start && connector.end
  if (!isBound && !isLineLongEnough(start, end)) return
  const elbow = box.points ? { points: box.points, height: box.height } : {}
  addShapeElement('connector', box, { ...presetOverrides(), connector, ...elbow })
}

const presetOverrides = () => {
  const { route: _route, ...overrides } = pendingShapePreset.value
  return overrides
}

const placeText = (e: MouseEvent) => {
  const point = toSlideCoords(e)
  pendingShapeType.value = null
  addTextElement(undefined, { left: point.x, top: point.y })
}

const handleMouseDown = (e: MouseEvent) => {
  if (pendingShapeType.value === 'text') return placeText(e)
  startBind = null
  if (isConnector.value) startBind = findBind(e)
  hoverBind.value = null

  startDrawing(e, (rect: DrawRect, start: Point, end: Point) => {
    if (isShiftLocked.value && isLine.value) end = snapToNearest45(start, end)

    if (isConnector.value) {
      addConnector(start, end)
      pendingShapeType.value = null
      return
    }

    const drawnAsLine = isLine.value
    const isBigEnough = drawnAsLine ? isLineLongEnough(start, end) : isRectBigEnough(rect)
    const drawnBounds: ShapeBounds = drawnAsLine ? getLineBounds(start, end) : rect

    addShapeElement(
      pendingShapeType.value,
      isBigEnough ? drawnBounds : getDefaultBounds(start),
      presetOverrides(),
    )
    pendingShapeType.value = null
  })
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Shift' && isDrawing.value) {
    isShiftLocked.value = true
  }
  if (e.key === 'Escape' && pendingShapeType.value) {
    cancelDrawing()
    pendingShapeType.value = null
  }
}

const handleKeyUp = (e: KeyboardEvent) => {
  if (e.key === 'Shift') isShiftLocked.value = false
}

onMounted(() => {
  document.addEventListener('keydown', handleKeyDown)
  document.addEventListener('keyup', handleKeyUp)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeyDown)
  document.removeEventListener('keyup', handleKeyUp)
  cancelDrawing()
})
</script>
