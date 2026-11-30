<template>
  <header
    class="flex shrink-0 items-center justify-between gap-2 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.875rem)]"
  >
    <div class="flex min-w-0 items-center gap-1">
      <Button
        variant="ghost"
        class="-ml-1.5"
        :aria-label="back ? __('Back') : __('Close')"
        @click="(event: MouseEvent) => emit('leave', event)"
      >
        <template #icon>
          <ChevronLeft v-if="back" class="size-5 text-ink-gray-7" />
          <X v-else class="size-5 text-ink-gray-7" />
        </template>
      </Button>
      <h2 class="truncate text-xl font-medium text-ink-gray-9">{{ title }}</h2>
    </div>
    <slot />
  </header>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { ChevronLeft, X } from 'lucide-vue-next'

import { translate as __ } from '@/platform/translation'

defineProps<{
  title: string
  back?: boolean
}>()
const emit = defineEmits<{ leave: [event: MouseEvent] }>()
</script>
