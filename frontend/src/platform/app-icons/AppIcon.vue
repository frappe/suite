<script setup lang="ts">
import { computed } from 'vue'

import { resolvedMode } from '@/platform/theme'

import { GLYPH_SVG_ATTRS, glyphElements, type AppIconName } from './glyphs'

const { name } = defineProps<{ name: AppIconName }>()

const elements = computed(() => glyphElements(name, { theme: resolvedMode.value }))
</script>

<template>
  <svg v-bind="GLYPH_SVG_ATTRS" aria-hidden="true" :data-app-icon="name">
    <component
      :is="element.tag"
      v-for="(element, index) in elements"
      :key="index"
      v-bind="element.attrs"
    />
  </svg>
</template>
