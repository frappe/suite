<template>
  <span
    class="size-2.5 shrink-0 rounded-full transition-opacity"
    :class="hidden && 'opacity-30'"
    :style="{ background: eventColor(color ?? undefined) }"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { eventColor } from '@/apps/calendar/utils/color'

defineProps<{ color?: string | null; hidden?: boolean }>()
</script>
