<template>
  <Teleport defer :to="into ?? 'body'" :disabled="!isMobile || !into">
    <slot />
  </Teleport>
</template>

<script setup lang="ts">
import { useScreenSize } from '@/apps/mail/utils/composables'

defineProps<{ into: HTMLElement | null }>()

const { isMobile } = useScreenSize()
</script>
