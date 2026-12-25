<template>
  <LoadedPicker v-model="icon" />
</template>

<script setup lang="ts">
import { defineLazyPart } from '@/platform/load-failure/lazyPart'

import { useIconSprite } from './sprite'

const icon = defineModel<string | null>()

const loadIconSprite = useIconSprite()
const LoadedPicker = defineLazyPart(async () => {
  const [{ IconPicker }] = await Promise.all([import('./spritePicker'), loadIconSprite()])
  return IconPicker
})
</script>
