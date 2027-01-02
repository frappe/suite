<template>
  <div class="slides-container">
    <div
      v-for="slide in slides"
      :key="slide.clientId"
      class="slide-page"
      :style="getSlidePageStyles(slide)"
    >
      <SlideElement
        v-for="element in slide?.elements"
        :key="`export-${element.id}`"
        mode="export"
        :element="element"
        :data-index="element.id"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue'

import SlideElement from '@/apps/slides/components/SlideElement.vue'
import type { SlideElementData } from '@/apps/slides/types'

interface ExportSlide {
  clientId?: string
  background?: string
  elements?: SlideElementData[]
}

defineProps<{
  slides: ExportSlide[]
}>()

const getSlidePageStyles = (slide: ExportSlide): CSSProperties => {
  return {
    inset: 0,
    background: slide.background || 'white',
    outline: `9999px solid ${slide.background || 'white'}`,
    outlineOffset: '-9999px',
  }
}
</script>

<style>
@media print {
  body > * {
    display: none !important;
  }

  .slides-container {
    display: block !important;
  }

  .slides-container .slide-page {
    display: block !important;
  }

  @page {
    size: 960px 540px;
    margin: 0;
  }
}

.slides-container {
  display: none;
  background: white;
}

.slide-page {
  position: relative;
  width: 960px !important;
  height: 540px !important;
  transform: none !important;
  page-break-after: always;
  overflow: hidden;
}
</style>
