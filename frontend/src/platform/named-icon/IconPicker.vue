<template>
  <LoadedPicker v-model="icon" />
</template>

<script setup lang="ts">
import { handleLoadFailure } from '@/platform/load-failure/handled'
import { defineLazyPart } from '@/platform/load-failure/lazyPart'

import { useIconSprite } from './sprite'

const icon = defineModel<string | null>()

const loadIconSprite = useIconSprite()
const LoadedPicker = defineLazyPart(async () => {
  const picker = import('./spritePicker')
  picker.catch(handleLoadFailure)
  const [{ IconPicker }] = await Promise.all([picker, loadIconSprite()])
  return IconPicker
})
</script>
