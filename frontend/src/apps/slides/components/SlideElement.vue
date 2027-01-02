<template>
  <div :style="elementStyle">
    <component
      :is="getDynamicComponent(element.type)"
      :key="getElementKey(element)"
      :element="element"
      :mode="mode"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

import ImageElement from '@/apps/slides/components/ImageElement.vue'
import ShapeElement from '@/apps/slides/components/ShapeElement.vue'
import TableElement from '@/apps/slides/components/TableElement.vue'
import TextElement from '@/apps/slides/components/TextElement.vue'
import VideoElement from '@/apps/slides/components/VideoElement.vue'
import { activeElementIds } from '@/apps/slides/stores/element'
import {
  followerGeometry,
  interactionOffset,
  rotationDelta,
} from '@/apps/slides/stores/interaction'
import { slideBounds } from '@/apps/slides/stores/slide'
import { getTransitionKey } from '@/apps/slides/stores/transition'
import type { SlideElementData } from '@/apps/slides/types'
import { selectionColor } from '@/apps/slides/utils/constants'

const props = withDefaults(
  defineProps<{
    mode?: string
    highlight?: boolean
  }>(),
  {
    mode: 'editor',
    highlight: false,
  },
)

const getElementKey = (el: SlideElementData) => `${props.mode}-${getTransitionKey(el)}`

const element = defineModel<SlideElementData>('element', {
  required: true,
})

const isActive = computed(() => {
  return activeElementIds.value.includes(element.value.id)
})

const follower = computed(() =>
  props.mode == 'editor' ? followerGeometry.value[element.value.id] : undefined,
)

const elementStyle = computed<CSSProperties>(() => {
  const isActiveInEditor = isActive.value && props.mode == 'editor' && !follower.value
  const offsetLeft = isActiveInEditor ? interactionOffset.left : 0
  const offsetTop = isActiveInEditor ? interactionOffset.top : 0
  const offsetWidth = isActiveInEditor ? interactionOffset.width : 0
  const offsetHeight = isActiveInEditor ? interactionOffset.height : 0
  const box = follower.value ?? element.value

  const elementWidth = box.width != null ? `${box.width + offsetWidth}px` : 'auto'

  let elementHeight: string
  if (element.value.type == 'shape' && element.value.shapeType == 'line' && !box.points) {
    elementHeight = `${element.value.strokeWidth}px`
  } else if (box.height != null) {
    elementHeight = `${box.height + offsetHeight}px`
  } else {
    elementHeight = 'auto'
  }

  const elementRotation = box.rotation || 0

  const rotation =
    isActiveInEditor && isRotatable.value ? elementRotation + rotationDelta.value : elementRotation

  const offsetTransform =
    offsetLeft || offsetTop ? `translate(${offsetLeft}px, ${offsetTop}px)` : ''

  const transform = [offsetTransform, getTransform(rotation)].filter(Boolean).join(' ')

  const scale = slideBounds.scale || 1

  return {
    position: 'absolute',
    color: '#000000',
    width: elementWidth,
    height: elementHeight,
    left: `${box.left}px`,
    top: `${box.top}px`,
    outline: props.highlight
      ? `${selectionColor}92 ${element.value.locked ? 'dashed' : 'solid'} ${1.5 / scale}px`
      : 'none',
    outlineOffset: `-${0.75 / scale}px`,
    boxSizing: 'border-box',
    zIndex: element.value.zIndex,
    transform: transform,
    transformOrigin: getTransformOrigin(),
    minWidth: element.value.type == 'text' ? '2px' : '',
    pointerEvents: element.value.points ? 'none' : undefined,
  }
})

const isRotatable = computed(() => {
  return Boolean(element.value.type && ['shape', 'image'].includes(element.value.type))
})

const getTransform = (rotation: number) => {
  if (element.value.type == 'text') {
    const t = element.value.transform
    return t && t !== 'none' ? t : ''
  }
  if (!isRotatable.value) return ''
  return `rotate(${rotation}deg)`
}

const getTransformOrigin = () => {
  if (element.value.type == 'text') return element.value.transformOrigin
  if (!isRotatable.value) return ''
  return 'center center'
}

const getDynamicComponent = (type: string | undefined) => {
  switch (type) {
    case 'image':
      return ImageElement
    case 'video':
      return VideoElement
    case 'shape':
      return ShapeElement
    case 'table':
      return TableElement
    default:
      return TextElement
  }
}
</script>
