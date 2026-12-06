<template>
  <div class="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
    <div class="rounded-full bg-surface-gray-2 p-3 text-ink-gray-5">
      <span
        class="size-6"
        :class="missing ? 'lucide-calendar-x' : 'lucide-wifi-off'"
        aria-hidden="true"
      />
    </div>
    <h1 class="text-lg-medium text-ink-gray-8">{{ title }}</h1>
    <p class="max-w-sm text-p-base text-ink-gray-5">{{ message }}</p>
    <Button v-if="!missing" class="mt-2" :label="__('Try again')" @click="emit('retry')" />
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

defineProps<{ missing: boolean; title: string; message: string }>()
const emit = defineEmits<{ retry: [] }>()
</script>
