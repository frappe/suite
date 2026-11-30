<template>
  <span class="pointer-events-none absolute inset-0">
    <span data-slot="area-progress-status" role="status" class="sr-only">{{ status }}</span>
    <Transition leave-active-class="transition-opacity duration-500" leave-to-class="opacity-0">
      <span
        v-if="progress && shown"
        data-slot="area-progress-dot"
        data-icon-dot
        :data-tone="progress.tone"
        :data-attention="progress.attention"
        aria-hidden="true"
        :class="[ICON_DOT, progress.attention ? 'bg-surface-red-6' : 'bg-surface-orange-6']"
      />
    </Transition>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { progressState, type AreaProgress } from '@/shell/areaProgress'
import { ICON_DOT } from '@/shell/iconDot'

const props = defineProps<{
  progress: AreaProgress | null
  label: string
}>()

const status = computed(() => {
  const state = progressState(props.progress)
  return state ? `${props.label}: ${state}` : ''
})
const shown = computed(() => {
  const progress = props.progress
  if (!progress) return false
  return progress.attention || (progress.fraction != null && progress.tone !== 'done')
})
</script>
