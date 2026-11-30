<template>
  <div class="flex h-14 items-center gap-1 px-1">
    <template v-if="withMenu">
      <button
        type="button"
        aria-haspopup="dialog"
        class="touch-target ml-3 flex h-10 min-w-0 items-center gap-1 pr-2 transition-opacity active:opacity-60"
        @click="openAreaSidebar('mail')"
      >
        <span :class="[TITLE, 'text-3xl']">{{ title }}</span>
        <ChevronDown class="text-ink-gray-5 size-5 shrink-0" />
      </button>
      <div class="flex-1" />
    </template>
    <div v-else class="flex min-w-0 flex-1 items-center" :class="{ 'pl-3': !withBack }">
      <button v-if="withBack" :aria-label="__('Back')" :class="ICON_SLOT" @click="emit('back')">
        <ChevronLeft class="size-5" />
      </button>
      <span :class="[TITLE, compact ? 'text-xl' : 'text-3xl']">{{ title }}</span>
    </div>
    <slot name="actions" />
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, ChevronLeft } from 'lucide-vue-next'

import { openAreaSidebar } from '@/platform/area-sidebar'

defineProps<{
  title: string
  withMenu?: boolean
  withBack?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{ back: [] }>()

const ICON_SLOT =
  'touch-target text-ink-gray-6 active:bg-surface-gray-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full'
const TITLE = 'text-ink-gray-8 truncate !font-semibold tracking-[-0.01em]'
</script>
