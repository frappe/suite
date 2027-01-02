<template>
  <div>
    <RotateHandle v-if="showRotateHandle" />

    <ResizeHandle
      v-for="resizeHandle in resizeHandles"
      v-show="resizeHandle.isVisible"
      :key="resizeHandle.direction"
      :direction="resizeHandle.direction"
      :currentResizer="currentResizer"
      :filled="resizeHandle.filled"
      :snapping="resizeHandle.snapping"
      :position="resizeHandle.position"
      @startResize="(e) => startResize(e, resizeHandle.direction)"
    />

    <CornerHandle v-for="corner in cornerHandles" :key="corner" :corner="corner" />

    <ResizeIndicator
      v-show="currentResizer && !isElbow"
      :type="elementType"
      :dimensions="dimensions"
      :indicatorStyles="indicatorStyles"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref, type CSSProperties, type Ref } from 'vue'

import CornerHandle from '@/apps/slides/components/CornerHandle.vue'
import ResizeHandle from '@/apps/slides/components/ResizeHandle.vue'
import ResizeIndicator from '@/apps/slides/components/ResizeIndicator.vue'
import RotateHandle from '@/apps/slides/components/RotateHandle.vue'
import { activeElement } from '@/apps/slides/stores/element'
import { pendingConnector, pendingPoints } from '@/apps/slides/stores/interaction'
import { selectionBounds, slideBounds } from '@/apps/slides/stores/slide'

interface ResizerContext {
  currentResizer?: Ref<string | null>
  startResize?: (e: MouseEvent, direction: string) => void
}

interface CornerRadiusContext {
  isHovered?: Ref<boolean>
  isRounding?: Ref<boolean>
}

const props = withDefaults(
  defineProps<{
    elementType: string
    dimensions?: { width?: number; height?: number }
  }>(),
  {
    dimensions: () => ({}),
  },
)

const { currentResizer = ref<string | null>(null), startResize = () => {} } =
  inject<ResizerContext>('resizer', {})
const { isHovered = ref(false), isRounding = ref(false) } = inject<CornerRadiusContext>(
  'cornerRadius',
  {},
)

const showRotateHandle = computed(() => {
  return !['line', 'text', 'table', 'video'].includes(props.elementType)
})

const isResizeHandleVisible = (resizer: string) => {
  if (!currentResizer.value) return true
  return currentResizer.value === resizer
}

const resizeHandles = computed(() => {
  let directions: string[] = []
  if (['rectangle', 'oval'].includes(props.elementType)) {
    directions = [
      'left',
      'right',
      'top',
      'bottom',
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
    ]
  } else if (['image', 'video'].includes(props.elementType)) {
    directions = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
  } else if (props.elementType === 'line') {
    directions = ['line-left', 'line-right']
  } else if (['text', 'table'].includes(props.elementType)) {
    directions = ['text-left', 'text-right']
  } else {
    directions = [
      'left',
      'right',
      'top',
      'bottom',
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
    ]
  }

  return directions.map((direction) => ({
    direction,
    isVisible: isResizeHandleVisible(direction),
    filled: isEndBound(direction),
    snapping: !!pendingConnector.value && currentResizer.value === direction,
    position: getElbowEnd(direction),
  }))
})

const getElbowEnd = (direction: string): { x: number; y: number } | null => {
  const points = pendingPoints.value ?? activeElement.value?.points
  if (!points) return null
  return (direction === 'line-left' ? points[0] : points.at(-1)) ?? null
}

const isElbow = computed(() => !!activeElement.value?.points)

const isEndBound = (direction: string) => {
  const connector = pendingConnector.value ?? activeElement.value?.connector
  if (!connector) return false
  if (direction === 'line-left') return !!connector.start
  if (direction === 'line-right') return !!connector.end
  return false
}

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const

const ROUNDABLE = ['rectangle', 'image', 'video']

const cornerHandles = computed(() => {
  if (!ROUNDABLE.includes(props.elementType) || currentResizer.value) return []

  if (!isHovered.value && !isRounding.value) return []

  const shortestSidePx =
    Math.min(selectionBounds.width, selectionBounds.height) * (slideBounds.scale || 1)
  return shortestSidePx >= 44 ? CORNERS : []
})

const getScaledValue = (value: number) => `${value / (slideBounds.scale || 1)}px`

const getTextIndicatorPosition = (): CSSProperties => {
  const resizer = currentResizer.value ?? ''
  const offsetX = `${20 / (slideBounds.scale || 1) + selectionBounds.width}px`
  const offsetY = getScaledValue(12)

  return {
    left: resizer.includes('text-right') ? offsetX : 'auto',
    right: resizer.includes('text-left') ? offsetX : 'auto',
    top: `calc(50% - ${offsetY})`,
  }
}

const getLineIndicatorPosition = (): CSSProperties => {
  const offset = getScaledValue(8)

  return {
    left: currentResizer.value === 'line-left' ? offset : 'auto',
    right: currentResizer.value === 'line-right' ? offset : 'auto',
    top: offset,
  }
}

const getMediaIndicatorPosition = (): CSSProperties => {
  const resizer = currentResizer.value ?? ''
  const offset = getScaledValue(8)
  const horizontal = resizer.includes('right') ? { right: offset } : { left: offset }
  const vertical = resizer.includes('bottom') ? { bottom: offset } : { top: offset }

  return { ...horizontal, ...vertical }
}

const getPositionStyles = (): CSSProperties => {
  if (['text', 'table'].includes(props.elementType)) {
    return getTextIndicatorPosition()
  } else if (props.elementType === 'line') {
    return getLineIndicatorPosition()
  }
  return getMediaIndicatorPosition()
}

const indicatorStyles = computed<CSSProperties>(() => {
  if (!currentResizer.value) return {}

  const positionStyles = getPositionStyles()

  return {
    fontSize: getScaledValue(10),
    borderRadius: getScaledValue(6),
    padding: getScaledValue(4),
    ...positionStyles,
  }
})
</script>
