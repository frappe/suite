<template>
  <div class="pointer-events-none relative h-0 shrink-0" aria-hidden="true">
    <div
      class="absolute inset-x-0 top-0 flex items-center justify-center overflow-hidden pb-2"
      :style="{
        height: `${offset}px`,
        opacity: refreshing ? 1 : progress,
        transition: eased(['height', 'opacity']),
      }"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        class="text-ink-gray-5 size-5 shrink-0"
        :class="{ 'animate-spin': refreshing }"
      >
        <path
          d="M21 12a9 9 0 1 1-6.219-8.56"
          pathLength="1"
          :style="{
            strokeDasharray: `${refreshing ? 1 : progress} 1`,
            transition: eased(['stroke-dasharray']),
          }"
        />
      </svg>
    </div>
  </div>
</template>

<script setup lang="ts">
import { SETTLE_MS } from '@/apps/mail/composables/usePullToRefresh'

const { pulling } = defineProps<{
  offset: number
  progress: number
  pulling: boolean
  refreshing: boolean
}>()

const eased = (properties: string[]) =>
  pulling
    ? 'none'
    : properties.map((name) => `${name} ${SETTLE_MS}ms var(--page-slide-ease)`).join(', ')
</script>
