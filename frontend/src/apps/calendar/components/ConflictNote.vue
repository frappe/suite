<script setup lang="ts">
import { CalendarClock, CalendarOff } from 'lucide-vue-next'
import { computed } from 'vue'

import { conflictWhen } from '@/apps/calendar/composables/useAvailability'
import type { BusyCandidate } from '@/apps/calendar/utils/availability'
import { isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { isTimeOff } from '@/apps/calendar/utils/timeOff'

type Conflict = BusyCandidate & { title?: string | null; keywords?: string[] | null }

const { conflicts } = defineProps<{ conflicts: Conflict[] }>()

const timeOffText = computed(() => {
  const timeOff = conflicts.find(isTimeOff)
  if (!timeOff) return ''
  return isAllDayEvent({ ...timeOff, show_without_time: !!timeOff.show_without_time })
    ? __("You're off on this day")
    : __("You're off {0}", [conflictWhen(timeOff)])
})

const text = computed(() => {
  const [first, ...rest] = conflicts.filter((conflict) => !isTimeOff(conflict))
  if (!first) return ''
  const title = first.title || __('Untitled event')
  return rest.length
    ? __('Overlaps {0}, {1}, and {2} more', [title, conflictWhen(first), rest.length])
    : __('Overlaps {0}, {1}', [title, conflictWhen(first)])
})
</script>

<template>
  <div
    v-if="timeOffText || text"
    class="flex flex-col gap-1 text-p-sm text-ink-amber-7"
    role="status"
  >
    <p v-if="timeOffText" class="flex items-start gap-1.5">
      <CalendarOff class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ timeOffText }}</span>
    </p>
    <p v-if="text" class="flex items-start gap-1.5">
      <CalendarClock class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ text }}</span>
    </p>
  </div>
</template>
