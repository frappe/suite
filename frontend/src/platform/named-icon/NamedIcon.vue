<template>
  <component :is="inlineIcon" v-if="inlineIcon" />
  <svg
    v-else
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <use :href="`#${name}`" />
  </svg>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'

import { INLINE_ICONS } from './inlineIcons'
import { useIconSprite } from './sprite'

const { name } = defineProps<{ name: string }>()

const loadIconSprite = useIconSprite()
const spriteFailed = ref(false)
const inlineIcon = computed(
  () => INLINE_ICONS.get(name) ?? (spriteFailed.value ? INLINE_ICONS.get('folder') : undefined),
)
watchEffect(() => {
  if (!inlineIcon.value) {
    loadIconSprite().catch((error: unknown) => {
      spriteFailed.value = true
      console.error(error)
    })
  }
})
</script>
