<template>
  <div class="flex flex-col gap-2">
    <div class="h-1 w-full rounded-full bg-surface-gray-4">
      <div
        class="h-1 rounded-full"
        :class="usedPercentage > RED_FROM ? 'bg-surface-red-8' : 'bg-surface-gray-10'"
        :style="{ width: `${usedPercentage}%`, maxWidth: '100%' }"
      />
    </div>
    <span
      v-if="collapsed"
      class="-mx-2 min-h-4 w-8 text-center text-xs leading-4 tabular-nums"
      :class="usedPercentage > RED_FROM ? 'text-ink-red-6' : 'text-ink-gray-5'"
    >
      {{ limited ? `${Math.round(usedPercentage)}%` : '' }}
    </span>
    <span v-else class="line-clamp-1 text-xs leading-4 text-ink-gray-5">{{ label }}</span>
  </div>
</template>

<script setup lang="ts">
const RED_FROM = 80

const {
  usedPercentage,
  label,
  limited = true,
  collapsed = false,
} = defineProps<{
  usedPercentage: number
  label: string
  limited?: boolean
  collapsed?: boolean
}>()
</script>
