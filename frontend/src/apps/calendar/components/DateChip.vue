<template>
  <div
    class="border-outline-gray-2 bg-surface-base shrink-0 overflow-hidden rounded-4 border text-center"
    :class="small ? 'w-9' : 'w-10'"
  >
    <div
      class="border-outline-gray-1 border-b py-px uppercase leading-4"
      :class="[
        small ? 'text-[10px]' : 'text-[11px]',
        'text-ink-gray-7',
        color ? '' : 'bg-surface-gray-2',
      ]"
      :style="band"
    >
      {{ month }}
    </div>
    <div
      class="text-ink-gray-8 py-px tabular-nums"
      :class="small ? 'text-sm-semibold leading-4' : 'text-md-semibold leading-5'"
    >
      {{ day }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  month: string
  day: string
  color?: string
  small?: boolean
}>()

const band = computed(() =>
  props.color
    ? { backgroundColor: `color-mix(in srgb, ${props.color} 20%, var(--surface-base))` }
    : undefined,
)
</script>
