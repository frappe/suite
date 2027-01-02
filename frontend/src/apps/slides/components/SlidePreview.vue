<template>
  <div class="relative aspect-video overflow-hidden" :style="previewStyles">
    <div :style="slideStyles">
      <SlideElement
        v-for="element in elements"
        :key="`${mode}-${element.id}`"
        :mode="mode"
        :element="element"
        :data-index="element.id"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

import SlideElement from '@/apps/slides/components/SlideElement.vue'
import type { SlideElementData } from '@/apps/slides/types'

interface PreviewSlide {
  elements?: Array<SlideElementData | Record<string, unknown>> | string | null
  background?: string | null
  [key: string]: unknown
}

const props = withDefaults(
  defineProps<{
    slide: PreviewSlide
    scale?: number
    mode?: string
  }>(),
  {
    scale: 160 / 960,
    mode: 'thumbnail',
  },
)

const isSlideElement = (item: unknown): item is SlideElementData =>
  typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string'

const elements = computed<SlideElementData[]>(() => {
  const value = props.slide?.elements
  if (!value) return []
  if (Array.isArray(value)) return value.filter(isSlideElement)

  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter(isSlideElement) : []
  } catch {
    return []
  }
})

const previewStyles = computed<CSSProperties>(() => ({
  backgroundColor: props.slide?.background || '#ffffff',
}))

const slideStyles = computed<CSSProperties>(() => ({
  width: '960px',
  height: '540px',
  transformOrigin: 'top left',
  transform: `scale(${props.scale})`,
  position: 'absolute',
  top: '0',
  left: '0',
}))
</script>
