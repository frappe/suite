<template>
  <div :style="resizerStyles" @mousedown="$emit('startResize', $event)"></div>
</template>
<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

import { slideBounds } from '@/apps/slides/stores/slide'
import { getHandleBaseStyles, portColor, selectionColor } from '@/apps/slides/utils/constants'

const props = withDefaults(
  defineProps<{
    direction: string
    currentResizer?: string | null
    filled?: boolean
    snapping?: boolean
    position?: { x: number; y: number } | null
  }>(),
  {
    currentResizer: null,
    filled: false,
    snapping: false,
    position: null,
  },
)

defineEmits<{ startResize: [e: MouseEvent] }>()

const scaledPx = (value: number) => `${value / (slideBounds.scale || 1)}px`

const EDGE_THICKNESS = 7
const EDGE_LENGTH = 18

const getWidthResizerStyles = (): CSSProperties => {
  const resizer = props.direction

  const offset = `-${scaledPx(EDGE_THICKNESS / 2)}`
  return {
    ...getHandleBaseStyles(slideBounds.scale || 1),
    borderRadius: '9999px',
    cursor: 'ew-resize',
    left: resizer.includes('left') ? offset : 'auto',
    right: resizer.includes('right') ? offset : 'auto',
    top: `calc(50% - ${scaledPx(EDGE_LENGTH / 2)})`,
    width: scaledPx(EDGE_THICKNESS),
    height: scaledPx(EDGE_LENGTH),
  }
}

const getHeightResizerStyles = (): CSSProperties => {
  const resizer = props.direction

  const offset = `-${scaledPx(EDGE_THICKNESS / 2)}`
  return {
    ...getHandleBaseStyles(slideBounds.scale || 1),
    borderRadius: '9999px',
    cursor: 'ns-resize',
    left: `calc(50% - ${scaledPx(EDGE_LENGTH / 2)})`,
    top: resizer.includes('top') ? offset : 'auto',
    bottom: resizer.includes('bottom') ? offset : 'auto',
    width: scaledPx(EDGE_LENGTH),
    height: scaledPx(EDGE_THICKNESS),
  }
}

const cursorStyles = {
  'top-left': 'nwse-resize',
  'top-right': 'nesw-resize',
  'bottom-left': 'nesw-resize',
  'bottom-right': 'nwse-resize',
}

const isCornerKey = (key: string): key is keyof typeof cursorStyles => key in cursorStyles

const getDimensionResizerStyles = (): CSSProperties => {
  const resizer = props.direction
  const size = props.currentResizer ? 11 : 9
  const offset = `-${scaledPx(size / 2)}`
  return {
    ...getHandleBaseStyles(slideBounds.scale || 1),
    borderRadius: '9999px',
    top: resizer.includes('top') ? offset : 'auto',
    bottom: resizer.includes('bottom') ? offset : 'auto',
    left: resizer.includes('left') ? offset : 'auto',
    right: resizer.includes('right') ? offset : 'auto',
    width: scaledPx(size),
    height: scaledPx(size),
    cursor: isCornerKey(resizer) ? cursorStyles[resizer] : undefined,
  }
}

const getLineResizerStyles = (): CSSProperties => {
  const resizer = props.direction
  const snapped = props.snapping && props.filled

  const size = props.currentResizer ? 11 : 9
  const offset = `-${scaledPx(size / 2)}`
  const at = props.position
  const centred = (value: number) => `calc(${value}px - ${scaledPx(size / 2)})`
  const spot = at
    ? { left: centred(at.x), top: centred(at.y) }
    : {
        left: resizer === 'line-left' ? offset : 'auto',
        right: resizer === 'line-right' ? offset : 'auto',
        top: `calc(50% - ${scaledPx(size / 2)})`,
      }
  const scale = slideBounds.scale || 1
  const style: CSSProperties = {
    ...getHandleBaseStyles(scale),
    backgroundColor: snapped ? portColor : props.filled ? selectionColor : '#ffffff',
    borderRadius: '9999px',
    cursor: 'ew-resize',
    ...spot,
    width: scaledPx(size),
    height: scaledPx(size),
  }
  if (snapped) style.border = `${1 / scale}px solid ${portColor}`
  return style
}

const resizerStyles = computed<CSSProperties>(() => {
  switch (props.direction) {
    case 'text-left':
    case 'text-right':
    case 'left':
    case 'right':
      return getWidthResizerStyles()
    case 'top':
    case 'bottom':
      return getHeightResizerStyles()
    case 'top-left':
    case 'top-right':
    case 'bottom-left':
    case 'bottom-right':
      return getDimensionResizerStyles()
    case 'line-left':
    case 'line-right':
      return getLineResizerStyles()
    default:
      return {}
  }
})
</script>
