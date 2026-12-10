<script setup lang="ts">
import { CalendarClock, TreePalm } from 'lucide-vue-next'
import { computed } from 'vue'

import { conflictWhen } from '@/apps/calendar/composables/useAvailability'
import { eventSpan, type BusyCandidate } from '@/apps/calendar/utils/availability'
import {
  FRAPPE_ACCOUNT,
  FRAPPE_HOLIDAYS,
  FRAPPE_LEAVE,
  isFromFrappe,
} from '@/apps/calendar/utils/calendars'
import { isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { isTimeOff } from '@/apps/calendar/utils/timeOff'
import { userTimeZone } from '@/platform/time-zone'

type Conflict = BusyCandidate & { title?: string | null; keywords?: string[] | null }

// dated: the form spans several days, so each note says which day it is about.
const { conflicts, dated = false } = defineProps<{ conflicts: Conflict[]; dated?: boolean }>()

const allDay = (conflict: Conflict) =>
  isAllDayEvent({ ...conflict, show_without_time: !!conflict.show_without_time })
const DAY = 'ddd D MMM'
// "Fri 2 Oct", "23 – 30 Oct" or "28 Oct – 3 Nov".
const daysOf = (conflict: Conflict) => {
  const span = eventSpan(conflict)
  const start = span.start.tz(userTimeZone())
  const last = span.end.tz(userTimeZone()).subtract(1, 'minute')
  if (start.isSame(last, 'day')) return start.format(DAY)
  return `${start.format(start.isSame(last, 'month') ? 'D' : 'D MMM')} – ${last.format('D MMM')}`
}
// On a date, a same-day time range says AM or PM once: "Thu 17 Dec, 2:30–3:30 PM".
const whenOf = (conflict: Conflict) => {
  if (!dated) return conflictWhen(conflict)
  if (allDay(conflict)) return daysOf(conflict)
  const span = eventSpan(conflict)
  const start = span.start.tz(userTimeZone())
  const end = span.end.tz(userTimeZone())
  if (!start.isSame(end, 'day')) return conflictWhen(conflict)
  const from = start.format(start.format('A') === end.format('A') ? 'h:mm' : 'h:mm A')
  return `${start.format(DAY)}, ${from}–${end.format('h:mm A')}`
}

const fromFrappe = (calendar: string) => (conflict: Conflict) =>
  conflict.calendars?.[0]?.calendar === `${FRAPPE_ACCOUNT}|${calendar}`
const isHoliday = fromFrappe(FRAPPE_HOLIDAYS)
const isLeave = fromFrappe(FRAPPE_LEAVE)

// The days the writer is away, earliest first: their own time off, holidays and leave.
const away = computed(() =>
  conflicts
    .filter((conflict) => isTimeOff(conflict) || isHoliday(conflict) || isLeave(conflict))
    .sort((a, b) => eventSpan(a).start.valueOf() - eventSpan(b).start.valueOf()),
)

// One day away reads as a sentence.
const awaySentence = (conflict: Conflict) => {
  if (isHoliday(conflict)) {
    const name = conflict.title || __('a holiday')
    return dated
      ? __("You're off on {0} for {1}", [daysOf(conflict), name])
      : __("You're off for {0}", [name])
  }
  if (isLeave(conflict)) {
    const kind = conflict.title || __('leave')
    const on = dated ? __('{0} on {1}', [kind, daysOf(conflict)]) : kind
    return conflict.status === 'Tentative'
      ? __("You're on {0}, awaiting approval", [on])
      : __("You're on {0}", [on])
  }
  if (!allDay(conflict)) return __("You're off {0}", [whenOf(conflict)])
  return dated ? __("You're off on {0}", [daysOf(conflict)]) : __("You're off on this day")
}

// Several read as a list under one "You're off": what each is, and when if that needs saying.
// A list takes at most three lines: all of it when it fits, else two and a count of the rest,
// so it never spends a line on "and 1 more" where the one would have fitted.
const MOST_LINES = 3
const capped = (lines: string[]) =>
  lines.length <= MOST_LINES
    ? lines
    : [...lines.slice(0, MOST_LINES - 1), __('and {0} more', [lines.length - MOST_LINES + 1])]
const AWAY = __("You're off")
const awayLine = (conflict: Conflict) => {
  const title = isHoliday(conflict)
    ? conflict.title || __('Holiday')
    : isLeave(conflict)
      ? conflict.title || __('Leave')
      : conflict.title || __('Time off')
  const name =
    isLeave(conflict) && conflict.status === 'Tentative'
      ? __('{0} (awaiting approval)', [title])
      : title
  const when = !allDay(conflict) ? whenOf(conflict) : dated ? daysOf(conflict) : ''
  return when ? __('{0}, {1}', [name, when]) : name
}
const awayLines = computed(() => capped(away.value.map(awayLine)))

// The events it overlaps. One alone reads as a sentence; otherwise they list with when they are,
// capped like the days off.
const overlapping = computed(() =>
  conflicts.filter((conflict) => !isTimeOff(conflict) && !isFromFrappe(conflict)),
)
const titleOf = (conflict: Conflict) => conflict.title || __('Untitled event')
const OVERLAPS = __('Overlaps')
// Across several days the day is enough; a time on each line makes the list hard to scan.
const listedWhen = (conflict: Conflict) => (dated ? daysOf(conflict) : whenOf(conflict))
// Once either part is a list under a heading, both are, so the two read alike.
const headed = computed(() => away.value.length > 1 || overlapping.value.length > 1)
const listed = computed(() =>
  !overlapping.value.length || !headed.value
    ? []
    : capped(
        overlapping.value.map((conflict) =>
          __('{0}, {1}', [titleOf(conflict), listedWhen(conflict)]),
        ),
      ),
)
const text = computed(() => {
  const [only] = overlapping.value
  if (!only || listed.value.length) return ''
  return __('Overlaps {0}, {1}', [titleOf(only), whenOf(only)])
})
</script>

<template>
  <div
    v-if="away.length || overlapping.length"
    class="flex flex-col gap-1 text-p-sm text-ink-amber-7"
    role="status"
  >
    <p v-if="away.length && !headed" class="flex items-start gap-1.5">
      <TreePalm class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ awaySentence(away[0]) }}</span>
    </p>
    <div v-else-if="away.length" class="flex items-start gap-1.5">
      <TreePalm class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <div class="min-w-0">
        <p class="font-medium">{{ AWAY }}</p>
        <p v-for="(line, i) in awayLines" :key="i">{{ line }}</p>
      </div>
    </div>
    <div v-if="listed.length" class="flex items-start gap-1.5">
      <CalendarClock class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <div class="min-w-0">
        <p class="font-medium">{{ OVERLAPS }}</p>
        <p v-for="(line, i) in listed" :key="i">{{ line }}</p>
      </div>
    </div>
    <p v-else-if="text" class="flex items-start gap-1.5">
      <CalendarClock class="mt-0.5 size-3.5 shrink-0" :stroke-width="1.5" />
      <span class="min-w-0">{{ text }}</span>
    </p>
  </div>
</template>
