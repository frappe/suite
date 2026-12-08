<script setup lang="ts">
import { CalendarClock, Flag, Luggage, TreePalm } from 'lucide-vue-next'
import { computed } from 'vue'

import { conflictWhen } from '@/apps/calendar/composables/useAvailability'
import type { BusyCandidate } from '@/apps/calendar/utils/availability'
import {
  FRAPPE_ACCOUNT,
  FRAPPE_HOLIDAYS,
  FRAPPE_LEAVE,
  isFromFrappe,
} from '@/apps/calendar/utils/calendars'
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

const fromFrappe = (calendar: string) => (conflict: Conflict) =>
  conflict.calendars?.[0]?.calendar === `${FRAPPE_ACCOUNT}|${calendar}`

const holidayText = computed(() => {
  const holiday = conflicts.find(fromFrappe(FRAPPE_HOLIDAYS))
  return holiday ? __("You're off for {0}", [holiday.title || __('a holiday')]) : ''
})

const leaveText = computed(() => {
  const leave = conflicts.find(fromFrappe(FRAPPE_LEAVE))
  if (!leave) return ''
  const kind = leave.title || __('leave')
  return leave.status === 'Tentative'
    ? __("You're on {0}, awaiting approval", [kind])
    : __("You're on {0}", [kind])
})

const text = computed(() => {
  const [first, ...rest] = conflicts.filter(
    (conflict) => !isTimeOff(conflict) && !isFromFrappe(conflict),
  )
  if (!first) return ''
  const title = first.title || __('Untitled event')
  return rest.length
    ? __('Overlaps {0}, {1}, and {2} more', [title, conflictWhen(first), rest.length])
    : __('Overlaps {0}, {1}', [title, conflictWhen(first)])
})
</script>

<template>
  <div
    v-if="timeOffText || holidayText || leaveText || text"
    class="flex flex-col gap-1 text-p-sm text-ink-amber-7"
    role="status"
  >
    <p v-if="timeOffText" class="flex items-start gap-1.5">
      <TreePalm class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ timeOffText }}</span>
    </p>
    <p v-if="holidayText" class="flex items-start gap-1.5">
      <Flag class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ holidayText }}</span>
    </p>
    <p v-if="leaveText" class="flex items-start gap-1.5">
      <Luggage class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ leaveText }}</span>
    </p>
    <p v-if="text" class="flex items-start gap-1.5">
      <CalendarClock class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ text }}</span>
    </p>
  </div>
</template>
