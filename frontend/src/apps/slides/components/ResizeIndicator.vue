<template>
  <div :style="styles" :class="indicatorClasses">
    <div v-if="type && ['text', 'table', 'line'].includes(type)">
      {{ Math.round(dimensions.width ?? 0) }}
    </div>
    <template v-else>
      <div>
        {{ Math.round(dimensions.width ?? 0) }} {{ __('×') }}
        {{ Math.round(dimensions.height ?? 0) }}
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

import { currentSlide } from '@/apps/slides/stores/slide'
import { isBackgroundColorDark } from '@/apps/slides/utils/color'

const props = withDefaults(
  defineProps<{
    type?: string | null
    dimensions?: { width?: number; height?: number }
    indicatorStyles?: CSSProperties
  }>(),
  {
    type: null,
    dimensions: () => ({}),
    indicatorStyles: () => ({}),
  },
)

const styles = computed<CSSProperties>(() => ({
  position: 'absolute',
  zIndex: 9999,
  ...props.indicatorStyles,
}))

const indicatorClasses = computed(() => {
  const baseClasses = 'backdrop-blur-sm opacity-85 text-black'
  const bgClass = isBackgroundColorDark(currentSlide.value.background)
    ? 'bg-white-overlay-600'
    : 'bg-gray-100'
  return `${baseClasses} ${bgClass}`
})
</script>
