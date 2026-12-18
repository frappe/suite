<template>
  <div class="-ms-2 flex min-w-0 items-center gap-1">
    <DatePicker
      :model-value="start"
      format="ddd D MMM"
      variant="ghost"
      :clearable="false"
      :aria-label="single ? __('Date') : __('Starts')"
      :class="fieldClass"
      @update:model-value="setStart"
    />
    <template v-if="!single">
      <span class="text-ink-gray-5" aria-hidden="true">–</span>
      <DatePicker
        :model-value="end"
        format="ddd D MMM"
        variant="ghost"
        :clearable="false"
        :aria-label="__('Ends')"
        :class="fieldClass"
        @update:model-value="setEnd"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { DatePicker } from 'frappe-ui'

import dayjs from '@/apps/calendar/utils/dayjs'
import { translate as __ } from '@/platform/translation'

defineProps<{ fieldClass: string; single?: boolean }>()
const start = defineModel<string>('start', { required: true })
const end = defineModel<string>('end', { required: true })

const DATE = 'YYYY-MM-DD'

const setStart = (day: string) => {
  if (!day) return
  const days = dayjs(end.value).diff(start.value, 'day')
  start.value = day
  end.value = dayjs(day).add(days, 'day').format(DATE)
}
const setEnd = (day: string) => {
  if (!day) return
  if (day < start.value) start.value = day
  end.value = day
}
</script>
