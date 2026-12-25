<template>
  <LoadedPicker v-model="icon" />
</template>

<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

import { useIconSprite } from './sprite'

const icon = defineModel<string | null>()

const loadIconSprite = useIconSprite()
const LoadedPicker = defineAsyncComponent(async () => {
  const [{ IconPicker }] = await Promise.all([import('./spritePicker'), loadIconSprite()])
  return IconPicker
})
</script>
