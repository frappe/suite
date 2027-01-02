<template>
  <Tooltip text="Unlock" :hover-delay="700">
    <div
      :style="[styles.handle, { pointerEvents: 'auto' }]"
      class="flex cursor-pointer items-center justify-center"
      :aria-label="__('Unlock')"
      @mousedown.stop
      @click="toggleLock()"
    >
      <div :style="styles.stem"></div>
      <span
        class="lucide-lock-open"
        :style="[styles.icon, { transform: `rotate(${-rotation}deg)` }]"
        aria-hidden="true"
      />
    </div>
  </Tooltip>
</template>
<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import { toggleLock } from '@/apps/slides/stores/element'
import { slideBounds } from '@/apps/slides/stores/slide'
import { getStemHandleStyles, lockColor } from '@/apps/slides/utils/constants'

withDefaults(
  defineProps<{
    rotation?: number
  }>(),
  {
    rotation: 0,
  },
)

const styles = computed(() => getStemHandleStyles(slideBounds.scale, lockColor))
</script>
