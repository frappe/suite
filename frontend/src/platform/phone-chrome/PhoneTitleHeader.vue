<template>
  <div class="flex h-14 items-center gap-1 px-1">
    <template v-if="menuArea || menu">
      <button
        v-if="navArea"
        type="button"
        aria-haspopup="dialog"
        :aria-label="__('Menu')"
        :class="ICON_SLOT"
        @click="openAreaSidebar(navArea)"
      >
        <span class="lucide-menu size-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-haspopup="dialog"
        :aria-label="menuLabel"
        class="touch-target flex h-10 min-w-0 items-center gap-1 pr-2 transition-opacity active:opacity-60"
        :class="navArea ? 'ml-1' : 'ml-3'"
        @click="menuArea ? openAreaSidebar(menuArea) : emit('menu')"
      >
        <span :class="[TITLE, 'text-3xl']"
          ><slot name="title">{{ title }}</slot></span
        >
        <span class="lucide-chevron-down text-ink-gray-5 size-5 shrink-0" aria-hidden="true" />
      </button>
      <div class="flex-1" />
    </template>
    <div v-else class="flex min-w-0 flex-1 items-center" :class="{ 'pl-3': !withBack }">
      <button v-if="withBack" :aria-label="__('Back')" :class="ICON_SLOT" @click="emit('back')">
        <span class="lucide-chevron-left size-5" aria-hidden="true" />
      </button>
      <span :class="[TITLE, compact ? 'text-xl' : 'text-3xl']">{{ title }}</span>
    </div>
    <slot name="actions" />
  </div>
</template>

<script setup lang="ts">
import { openAreaSidebar } from '@/platform/area-sidebar'
import { translate as __ } from '@/platform/translation'

defineProps<{
  title: string
  menuArea?: string
  menu?: boolean
  menuLabel?: string
  navArea?: string
  withBack?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{ back: []; menu: [] }>()

const ICON_SLOT =
  'touch-target text-ink-gray-6 active:bg-surface-gray-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full'
const TITLE = 'text-ink-gray-8 truncate !font-semibold tracking-[-0.01em]'
</script>
