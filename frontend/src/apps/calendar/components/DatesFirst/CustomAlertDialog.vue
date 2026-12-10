<template>
  <component
    :is="isMobile ? BottomSheet : Dialog"
    :title="__('Custom alert')"
    :open="open"
    @update:open="(value: boolean) => (open = value)"
  >
    <div
      v-if="draft"
      class="flex flex-col gap-4"
      :class="isMobile && 'px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]'"
    >
      <TabButtons v-model="when" :options="WHEN_BUTTONS" class="self-start" />
      <!-- Equal widths; on a phone "Minutes" needs a little of the room "Start" has spare. -->
      <div
        v-if="draft.type === 'OffsetTrigger'"
        class="grid grid-cols-[3rem_1.2fr_1.05fr_0.85fr] gap-2 sm:grid-cols-[3rem_1fr_1fr_1fr]"
      >
        <FormControl
          v-model="draft.number"
          type="number"
          :aria-label="__('Amount')"
          min="0"
          class="min-w-0"
        />
        <FormControl
          v-model="draft.unit"
          type="select"
          :aria-label="__('Unit')"
          :options="UNIT_OPTIONS"
          class="min-w-0"
        />
        <FormControl
          v-model="draft.direction"
          type="select"
          :aria-label="__('Before or after')"
          :options="DIRECTION_OPTIONS"
          class="min-w-0"
        />
        <FormControl
          v-model="draft.relative_to"
          type="select"
          :aria-label="__('The event’s start or end')"
          :options="RELATIVE_TO_OPTIONS"
          class="min-w-0"
        />
      </div>
      <div v-else class="flex gap-2">
        <FormControl
          v-model="draft.date"
          type="date"
          format="D MMM YYYY"
          :aria-label="__('Date')"
          class="min-w-0 flex-1"
        />
        <FormControl
          v-model="draft.time"
          type="time"
          :interval="15"
          format="h:mm A"
          :aria-label="__('Time')"
          class="min-w-0 flex-1"
        />
      </div>
      <p class="text-p-sm text-ink-gray-6">{{ formatAlertPhrase(draft) }}</p>
      <Button v-if="isMobile" variant="solid" size="md" :label="__('Done')" @click="done" />
    </div>
    <template v-if="!isMobile" #actions>
      <div class="flex justify-end gap-2">
        <Button variant="outline" :label="__('Cancel')" @click="open = false" />
        <Button variant="solid" :label="__('Done')" class="min-w-16" @click="done" />
      </div>
    </template>
  </component>
</template>

<script setup lang="ts">
import { BottomSheet, Button, Dialog, FormControl, TabButtons } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'
import {
  DIRECTION_OPTIONS,
  RELATIVE_TO_OPTIONS,
  UNIT_OPTIONS,
} from '@/apps/calendar/utils/eventOptions'
import type { FormAlert } from '@/apps/calendar/utils/eventWrite'
import { formatAlertPhrase } from '@/apps/calendar/utils/format'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

// Edits one alert in full: any offset, or a fixed date and time. It keeps the alert's kind;
// email alerts are not offered until their mail has its own template.
const { alert, startDate } = defineProps<{ alert: FormAlert | null; startDate: string }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ save: [alert: FormAlert] }>()

const { isMobile } = useScreenSize()
const draft = ref<FormAlert | null>(null)
watch(open, (isOpen) => {
  if (isOpen) draft.value = alert ? { ...alert } : null
})

const WHEN_BUTTONS = [
  { label: __('Relative to event'), value: 'relative' },
  { label: __('On a date'), value: 'date' },
]
const when = computed({
  get: () => (draft.value?.type === 'AbsoluteTrigger' ? 'date' : 'relative'),
  set: (picked: string) => {
    const action = draft.value?.action ?? 'Display'
    draft.value =
      picked === 'date'
        ? {
            type: 'AbsoluteTrigger',
            action,
            date: dayjs(startDate).subtract(1, 'day').format('YYYY-MM-DD'),
            time: '09:00',
          }
        : {
            type: 'OffsetTrigger',
            action,
            number: 10,
            unit: 'minutes',
            direction: -1,
            relative_to: 'Start',
          }
  },
})

const done = () => {
  const picked = draft.value
  if (picked)
    emit(
      'save',
      picked.type === 'OffsetTrigger' ? { ...picked, number: Number(picked.number) || 0 } : picked,
    )
  open.value = false
}
</script>
