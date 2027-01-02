<template>
  <div v-for="(style, name) in guideStyles" :key="name" :style="style"></div>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

import { pairElementId } from '@/apps/slides/stores/element'
import { getElementDiv } from '@/apps/slides/stores/elementRegistry'
import { guideVisibilityMap, selectionBounds, slideBounds } from '@/apps/slides/stores/slide'
import { guideColor } from '@/apps/slides/utils/constants'

type GuideLine = 'left' | 'top' | 'right' | 'bottom' | 'centerX' | 'centerY'
type EdgeGuideKey = 'leftEdge' | 'rightEdge' | 'topEdge' | 'bottomEdge'

interface ActiveGuide {
  source: string
  line: GuideLine
}

const props = withDefaults(
  defineProps<{
    activeGuides?: { x: ActiveGuide | null; y: ActiveGuide | null }
    ongoingInteraction?: boolean
  }>(),
  {
    activeGuides: () => ({ x: null, y: null }),
    ongoingInteraction: false,
  },
)

const GUIDE_COLOR = `${guideColor}80`
const EDGE_GUIDE_COLOR = guideColor
const commonStyles: CSSProperties = { position: 'absolute', zIndex: 9999 }

const guideThickness = () => 1 / (slideBounds.scale || 1)

const getScaledValue = (value: number, axis: 'X' | 'Y') => {
  const scale = slideBounds.scale || 1
  if (axis == 'X') return (value - (slideBounds.left ?? 0)) / scale
  return (value - (slideBounds.top ?? 0)) / scale
}

const pairedBounds = computed(() => {
  const div = getElementDiv(pairElementId.value)
  if (!div) return null

  const rect = div.getBoundingClientRect()
  const left = getScaledValue(rect.left, 'X')
  const top = getScaledValue(rect.top, 'Y')
  const right = getScaledValue(rect.right, 'X')
  const bottom = getScaledValue(rect.bottom, 'Y')

  return { left, top, right, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 }
})

const selectionEdges = computed(() => ({
  left: selectionBounds.left,
  right: selectionBounds.left + selectionBounds.width,
  top: selectionBounds.top,
  bottom: selectionBounds.top + selectionBounds.height,
}))

const getVerticalCenterStyle = (): CSSProperties | null => {
  const snapped = props.ongoingInteraction && props.activeGuides?.x?.source === 'slide'
  if (!snapped && !guideVisibilityMap.centerY) return null

  const thickness = guideThickness()
  return {
    ...commonStyles,
    backgroundColor: GUIDE_COLOR,
    width: `${thickness}px`,
    height: '100%',
    left: `calc(50% - ${thickness / 2}px)`,
    top: '0',
  }
}

const getHorizontalCenterStyle = (): CSSProperties | null => {
  const snapped = props.ongoingInteraction && props.activeGuides?.y?.source === 'slide'
  if (!snapped && !guideVisibilityMap.centerX) return null

  const thickness = guideThickness()
  return {
    ...commonStyles,
    backgroundColor: GUIDE_COLOR,
    width: '100%',
    height: `${thickness}px`,
    left: '0',
    top: `calc(50% - ${thickness / 2}px)`,
  }
}

const getVerticalElementStyle = (): CSSProperties | null => {
  const guide = props.activeGuides?.x
  if (!props.ongoingInteraction || guide?.source !== 'element' || !pairedBounds.value) return null

  const neighbour = pairedBounds.value
  const selection = selectionEdges.value

  const top = Math.min(selection.top, neighbour.top)
  const bottom = Math.max(selection.bottom, neighbour.bottom)

  const thickness = guideThickness()
  return {
    ...commonStyles,
    borderColor: GUIDE_COLOR,
    borderStyle: 'dashed',
    borderWidth: `0 0 0 ${thickness}px`,
    left: `${neighbour[guide.line] - thickness / 2}px`,
    top: `${top}px`,
    height: `${bottom - top}px`,
  }
}

const getHorizontalElementStyle = (): CSSProperties | null => {
  const guide = props.activeGuides?.y
  if (!props.ongoingInteraction || guide?.source !== 'element' || !pairedBounds.value) return null

  const neighbour = pairedBounds.value
  const selection = selectionEdges.value

  const left = Math.min(selection.left, neighbour.left)
  const right = Math.max(selection.right, neighbour.right)

  const thickness = guideThickness()
  return {
    ...commonStyles,
    borderColor: GUIDE_COLOR,
    borderStyle: 'dashed',
    borderWidth: `${thickness}px 0 0 0`,
    top: `${neighbour[guide.line] - thickness / 2}px`,
    left: `${left}px`,
    width: `${right - left}px`,
  }
}

const getEdgeStyle = (direction: EdgeGuideKey): CSSProperties | null => {
  if (!guideVisibilityMap[direction]) return null

  const isVertical = ['leftEdge', 'rightEdge'].includes(direction)
  const thickness = `${2 / (slideBounds.scale || 1)}px`
  return {
    ...commonStyles,
    backgroundColor: EDGE_GUIDE_COLOR,
    width: isVertical ? thickness : '100%',
    height: isVertical ? '100%' : thickness,
    left: direction == 'leftEdge' ? '0.2px' : direction == 'rightEdge' ? 'auto' : '0',
    right: direction == 'rightEdge' ? '0.2px' : 'auto',
    top: direction == 'topEdge' ? '0.2px' : direction == 'bottomEdge' ? 'auto' : '0',
    bottom: direction == 'bottomEdge' ? '0.2px' : 'auto',
  }
}

const guideStyles = computed(() => {
  const guides = {
    centerVertical: getVerticalCenterStyle(),
    centerHorizontal: getHorizontalCenterStyle(),
    elementVertical: getVerticalElementStyle(),
    elementHorizontal: getHorizontalElementStyle(),
    leftEdge: getEdgeStyle('leftEdge'),
    rightEdge: getEdgeStyle('rightEdge'),
    topEdge: getEdgeStyle('topEdge'),
    bottomEdge: getEdgeStyle('bottomEdge'),
  }

  return Object.fromEntries(
    Object.entries(guides).filter((entry): entry is [string, CSSProperties] => Boolean(entry[1])),
  )
})
</script>
