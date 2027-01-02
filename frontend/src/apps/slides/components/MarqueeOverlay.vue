<template>
  <div v-if="isDrawing" :style="marqueeStyles"></div>
</template>
<script setup lang="ts">
import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  ref,
  type CSSProperties,
  type Ref,
} from 'vue'

import { useDrawRect } from '@/apps/slides/composables/useDrawRect'
import {
  activeElementIds,
  getElementPosition,
  isWithinOverlappingBounds,
  pendingShapeType,
  resetFocus,
  setActiveElements,
} from '@/apps/slides/stores/element'
import { getElementDiv } from '@/apps/slides/stores/elementRegistry'
import { currentSlide } from '@/apps/slides/stores/slide'
import type { SlideElementData } from '@/apps/slides/types'
import { selectionColor } from '@/apps/slides/utils/constants'

interface Point {
  x: number
  y: number
}

interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
}

interface DrawRect {
  left: number
  top: number
  width: number
  height: number
}

const slideDiv = inject<Ref<HTMLElement | null>>('slideDiv', ref(null))
const slideContainerDiv = inject<Ref<HTMLElement | null>>('slideContainerDiv', ref(null))

const emit = defineEmits<{ setIsSelecting: [selecting: boolean] }>()

const SELECTION_START_THRESHOLD = 4

const { isDrawing, drawRect, startDrawing, cancelDrawing } = useDrawRect()

const marqueeStyles = computed<CSSProperties>(() => ({
  position: 'absolute',
  backgroundColor: `${selectionColor}25`,
  width: `${drawRect.width}px`,
  height: `${drawRect.height}px`,
  left: `${drawRect.left}px`,
  top: `${drawRect.top}px`,
  boxSizing: 'border-box',
  zIndex: 9999,
  pointerEvents: 'none',
}))

const getRotatedRectCorners = (
  center: Point,
  halfWidth: number,
  halfHeight: number,
  rotation: number,
): Point[] => {
  const radians = (rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)

  const cornerAt = (x: number, y: number): Point => ({
    x: center.x + x * cos - y * sin,
    y: center.y + x * sin + y * cos,
  })

  return [
    cornerAt(-halfWidth, -halfHeight),
    cornerAt(halfWidth, -halfHeight),
    cornerAt(halfWidth, halfHeight),
    cornerAt(-halfWidth, halfHeight),
  ]
}

const getRectCorners = (bounds: Bounds): Point[] => [
  { x: bounds.left, y: bounds.top },
  { x: bounds.right, y: bounds.top },
  { x: bounds.right, y: bounds.bottom },
  { x: bounds.left, y: bounds.bottom },
]

const getProjectedSpan = (corners: Point[], axis: Point) => {
  const distances = corners.map((corner) => corner.x * axis.x + corner.y * axis.y)
  return { min: Math.min(...distances), max: Math.max(...distances) }
}

const spansOverlap = (a: { min: number; max: number }, b: { min: number; max: number }) =>
  a.min <= b.max && b.min <= a.max

const rectsOverlap = (cornersA: Point[], cornersB: Point[], axes: Point[]) =>
  axes.every((axis) =>
    spansOverlap(getProjectedSpan(cornersA, axis), getProjectedSpan(cornersB, axis)),
  )

const isRotatedElementWithinMarquee = (element: SlideElementData, marqueeBounds: Bounds) => {
  const div = getElementDiv(element.id)
  if (!div) return false

  const boundingBox = getElementPosition(element.id)
  const center = {
    x: (boundingBox.left + boundingBox.right) / 2,
    y: (boundingBox.top + boundingBox.bottom) / 2,
  }

  const rotation = element.rotation || 0
  const elementCorners = getRotatedRectCorners(
    center,
    div.offsetWidth / 2,
    div.offsetHeight / 2,
    rotation,
  )
  const marqueeCorners = getRectCorners(marqueeBounds)

  const radians = (rotation * Math.PI) / 180
  const elementAxis = { x: Math.cos(radians), y: Math.sin(radians) }
  const axes = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    elementAxis,
    { x: -elementAxis.y, y: elementAxis.x },
  ]

  return rectsOverlap(elementCorners, marqueeCorners, axes)
}

const isElbowWithinMarquee = (element: SlideElementData, marqueeBounds: Bounds) => {
  const baseLeft = element.left || 0
  const baseTop = element.top || 0
  const points = (element.points ?? []).map((point) => ({
    x: baseLeft + point.x,
    y: baseTop + point.y,
  }))
  return points.slice(1).some((point, i) => {
    const previous = points[i]
    return isWithinOverlappingBounds(marqueeBounds, {
      left: Math.min(previous.x, point.x),
      right: Math.max(previous.x, point.x),
      top: Math.min(previous.y, point.y),
      bottom: Math.max(previous.y, point.y),
    })
  })
}

const isElementWithinMarquee = (element: SlideElementData, marqueeBounds: Bounds) => {
  if (element.points) return isElbowWithinMarquee(element, marqueeBounds)
  if (element.rotation) return isRotatedElementWithinMarquee(element, marqueeBounds)
  return isWithinOverlappingBounds(marqueeBounds, getElementPosition(element.id))
}

const getElementsWithinMarquee = (rect: DrawRect) => {
  const marqueeBounds: Bounds = {
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
  }

  const elements: SlideElementData[] = currentSlide.value.elements
  return elements.flatMap((element) =>
    !element.locked && isElementWithinMarquee(element, marqueeBounds) ? [element.id] : [],
  )
}

const initSelection = (e: MouseEvent) => {
  activeElementIds.value = []
  emit('setIsSelecting', true)
  startDrawing(e, (finalRect: DrawRect) => {
    emit('setIsSelecting', false)
    const selectedElements = getElementsWithinMarquee(finalRect)
    if (selectedElements.length) setActiveElements(selectedElements)
  })
}

let cancelSelectionIntent: (() => void) | null = null

const watchForSelectionIntent = (downEvent: MouseEvent) => {
  const detectSelection = (moveEvent: MouseEvent) => {
    if (!moveEvent.buttons) return cancelSelectionIntent?.()

    const dx = moveEvent.clientX - downEvent.clientX
    const dy = moveEvent.clientY - downEvent.clientY
    if (Math.hypot(dx, dy) < SELECTION_START_THRESHOLD) return

    cancelSelectionIntent?.()

    initSelection(downEvent)
  }

  const deselectOnRelease = (upEvent: MouseEvent) => {
    cancelSelectionIntent?.()
    selectSlide(upEvent)
  }

  cancelSelectionIntent = () => {
    document.removeEventListener('mousemove', detectSelection)
    document.removeEventListener('mouseup', deselectOnRelease)
    cancelSelectionIntent = null
  }

  document.addEventListener('mousemove', detectSelection)
  document.addEventListener('mouseup', deselectOnRelease)
}

const handleMouseDown = (e: MouseEvent) => {
  if (pendingShapeType.value) return
  const target = e.target instanceof Element ? e.target : null
  const onBlankSurface =
    target === slideDiv.value ||
    target === slideContainerDiv.value ||
    Boolean(target?.matches('[data-slide-surface]'))
  if (!onBlankSurface) return

  watchForSelectionIntent(e)
}

const selectSlide = (e: MouseEvent) => {
  e.preventDefault()
  e.stopPropagation()
  resetFocus()
}

onMounted(() => {
  document.addEventListener('mousedown', handleMouseDown)
})

onBeforeUnmount(() => {
  cancelSelectionIntent?.()
  document.removeEventListener('mousedown', handleMouseDown)
  cancelDrawing()
})
</script>
