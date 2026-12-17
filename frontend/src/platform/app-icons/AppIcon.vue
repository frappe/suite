<script setup lang="ts">
import { computed } from 'vue'

import { resolvedMode } from '@/platform/theme'

import { GLYPH_SVG_ATTRS, glyphElements, type AppIconName, type IconTheme } from './glyphs'

const { name, theme } = defineProps<{ name: AppIconName; theme?: IconTheme }>()

const elements = computed(() => glyphElements(name, { theme: theme ?? resolvedMode.value }))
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
