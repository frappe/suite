<template>
  <div v-if="searches.length" class="pb-24">
    <div class="flex items-center justify-between pb-1 pl-4 pr-3 pt-2">
      <span class="text-ink-gray-5 text-sm">{{ __('Recent searches') }}</span>
      <Button variant="ghost" :label="__('Clear')" @click="emit('clear')" />
    </div>
    <div v-for="recent in searches" :key="recent.at" class="flex items-center pr-2">
      <button
        type="button"
        class="active:bg-surface-gray-2 flex min-h-12 min-w-0 flex-1 items-center gap-3 pl-4 pr-2"
        @click="emit('run', recent)"
      >
        <span class="lucide-history text-ink-gray-5 size-5 shrink-0" aria-hidden="true" />
        <span class="text-ink-gray-8 truncate text-lg">{{ recent.label }}</span>
      </button>
      <button
        type="button"
        :aria-label="__('Forget this search')"
        class="text-ink-gray-5 active:bg-surface-gray-2 flex size-10 shrink-0 items-center justify-center rounded-full"
        @click="emit('forget', recent)"
      >
        <span class="lucide-x size-4" aria-hidden="true" />
      </button>
    </div>
  </div>
  <p v-else class="text-ink-gray-5 text-p-sm px-8 pt-16 text-center">{{ hint }}</p>
</template>

<script setup lang="ts" generic="T extends RecentSearch">
import { Button } from 'frappe-ui'

import type { RecentSearch } from '@/platform/phone-search'
import { translate as __ } from '@/platform/translation'

defineProps<{
  searches: readonly T[]
  hint: string
}>()
const emit = defineEmits<{ run: [search: T]; forget: [search: T]; clear: [] }>()
</script>
