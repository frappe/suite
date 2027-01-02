<template>
  <div
    :style="[styles.handle, { cursor: 'grab' }]"
    class="flex items-center justify-center"
    @mousedown="startRotate"
  >
    <div :style="styles.stem"></div>
    <span class="lucide-rotate-cw" :style="styles.icon" aria-hidden="true" />
  </div>
</template>
<script setup lang="ts">
import { computed, inject } from 'vue'

import { slideBounds } from '@/apps/slides/stores/slide'
import { getStemHandleStyles } from '@/apps/slides/utils/constants'

const { startRotate } = inject<{ startRotate?: (e: MouseEvent) => void }>('rotator', {})

const styles = computed(() => getStemHandleStyles(slideBounds.scale))
</script>
