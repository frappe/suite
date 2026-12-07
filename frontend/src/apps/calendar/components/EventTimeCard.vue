<template>
  <div class="rounded-7 border border-outline-gray-2">
    <div class="flex items-center gap-3 border-b px-3.5 py-3">
      <Clock :size="16" class="icon shrink-0 text-ink-gray-5" />
      <span class="flex-1 text-base font-medium">{{ __('Date & time') }}</span>
      <FormControl
        :model-value="isAllDay"
        :label="__('All day')"
        type="checkbox"
        class="dark:[&_input:not(:checked)]:bg-surface-gray-2"
        @update:model-value="(value: boolean) => (isAllDay = value)"
      />
    </div>
    <div class="flex gap-3 p-3.5 max-sm:flex-col">
      <div v-for="side in SIDES" :key="side.label" class="min-w-0 flex-1 space-y-1.5">
        <label class="block text-xs text-ink-gray-5">{{ side.label }}</label>
        <div class="flex gap-2">
          <FormControl
            v-model="side.date.value"
            type="date"
            format="MMM D, YYYY"
            :placeholder="__('Select date')"
            class="min-w-0 flex-[7]"
          />
          <FormControl
            v-if="!isAllDay"
            v-model="side.time.value"
            type="time"
            :interval="15"
            format="h:mm A"
            :placeholder="__('Select time')"
            class="min-w-0 flex-[6]"
          />
        </div>
      </div>
    </div>
    <slot />
    <div class="px-3.5 pb-3.5">
      <div
        class="group -mx-1.5 flex cursor-pointer items-center gap-2 rounded-6 px-1.5 py-1.5 hover:bg-surface-gray-2"
        @click="emit('toggleRepeat')"
      >
        <FormControl
          :model-value="repeating"
          type="checkbox"
          class="pointer-events-none dark:[&_input:not(:checked)]:bg-surface-gray-2"
        />
        <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8">{{ repeatLabel }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FormControl } from 'frappe-ui'
import { Clock } from 'lucide-vue-next'

import { translate as __ } from '@/platform/translation'

const startDate = defineModel<string>('startDate')
const startTime = defineModel<string>('startTime')
const endDate = defineModel<string>('endDate')
const endTime = defineModel<string>('endTime')
const isAllDay = defineModel<boolean>('isAllDay')
const { repeating, repeatLabel } = defineProps<{ repeating: boolean; repeatLabel: string }>()
const emit = defineEmits<{ toggleRepeat: [] }>()

const SIDES = [
  { label: __('Starts'), date: startDate, time: startTime },
  { label: __('Ends'), date: endDate, time: endTime },
]
</script>
