<template>
  <Tooltip :text="formatFullDateTime(datetime)" :disabled="format === 'list'">
    <div class="text-ink-gray-5 text-nowrap text-xs" :class="{ 'mr-1': format !== 'list' }">
      {{ formattedDate }}
    </div>
  </Tooltip>
</template>
<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import {
  formatClockTime,
  formatFullDateTime,
  formatListTime,
  formatMessageTime,
  useMinuteClock,
} from '@/apps/mail/utils/datetime'

const { datetime, format = 'thread' } = defineProps<{
  datetime: string
  format?: 'thread' | 'clock' | 'list'
}>()

const now = useMinuteClock()

const formattedDate = computed(() => {
  if (format === 'clock') return formatClockTime(datetime)
  if (format === 'list') return formatListTime(datetime, now.value)
  return formatMessageTime(datetime, now.value)
})
</script>
