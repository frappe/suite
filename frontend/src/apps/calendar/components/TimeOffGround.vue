<template>
  <component :is="'style'">{{ daysOff }}</component>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'

interface Row {
  fromDate: string
  toDate: string
  fromTime?: string
  toTime?: string
  isAllDay?: boolean
}

const { rows, dayInView = null } = defineProps<{ rows: Row[]; dayInView?: string | null }>()

const MINUTES_IN_DAY = 24 * 60
const LINED = 'background-image:var(--time-off-hatch);background-attachment:fixed'
const DAY_VIEW_GRID = '[data-time-grid]:not([data-date-attr])'

const percent = (minutes: number) => `${(minutes / MINUTES_IN_DAY) * 100}%`
const hoursMask = (parts: { start: number; end: number }[]) => {
  const stops = [...parts]
    .sort((a, b) => a.start - b.start)
    .flatMap(({ start, end }) => [
      `transparent ${percent(start)}`,
      `#000 ${percent(start)} ${percent(end)}`,
      `transparent ${percent(end)}`,
    ])
  return `linear-gradient(to bottom,${stops.join(',')})`
}
const dateAttr = (date: string) => `[data-date-attr="${dayjs(date).toDate().toString()}"]`
const monthCell = (date: string) =>
  Array.from({ length: 7 }, (_, index) => {
    const weekStart = dayjs(date).subtract(index, 'day').format('YYYY-MM-DD')
    return `[data-week-row][data-strip-date="${weekStart}"] > :nth-child(${index + 1})`
  })

const daysOff = computed(() => {
  const shownDay = dayInView && dayjs(dayInView).format('YYYY-MM-DD')
  const dayViewGrid = (date: string) => [
    ...(date === shownDay ? [DAY_VIEW_GRID] : []),
    `[data-day-pane="${date}"] [data-time-grid]`,
  ]
  const wholeDays = new Set<string>()
  const stretches = new Map<string, { start: number; end: number }[]>()
  for (const row of rows) {
    const from = dayjs(`${row.fromDate}T${row.isAllDay ? '00:00' : row.fromTime}`)
    const to = dayjs(`${row.toDate}T${row.isAllDay ? '00:00' : row.toTime}`)
    if (!row.isAllDay && to.diff(from, 'minute') < MINUTES_IN_DAY) continue
    for (let day = from.startOf('day'); !day.isAfter(to, 'day'); day = day.add(1, 'day')) {
      const date = day.format('YYYY-MM-DD')
      if (row.isAllDay) {
        wholeDays.add(date)
        continue
      }
      const start = day.isSame(from, 'day') ? from.diff(day, 'minute') : 0
      const end = day.isSame(to, 'day') ? to.diff(day, 'minute') : MINUTES_IN_DAY
      if (end > start) stretches.set(date, [...(stretches.get(date) ?? []), { start, end }])
    }
  }
  const days = [...wholeDays].flatMap((date) => [
    dateAttr(date),
    ...dayViewGrid(date),
    ...monthCell(date),
  ])
  const bands = [...stretches].flatMap(([date, parts]) => {
    if (wholeDays.has(date)) return []
    const grids = [`[data-time-grid]${dateAttr(date)}`, ...dayViewGrid(date)]
    const band = grids.map((grid) => `${grid}::before`).join(',')
    return [
      `${band}{content:'';position:absolute;inset:0;pointer-events:none;${LINED};mask-image:${hoursMask(parts)}}`,
    ]
  })
  return [days.length ? `${days.join(',')}{${LINED}}` : '', ...bands].join('')
})
</script>

<style>
:root {
  --time-off-hatch: repeating-linear-gradient(
    135deg,
    var(--outline-gray-2) 0 1px,
    transparent 1px 7px
  );
}
.event:has(.time-off-mark) {
  background-color: var(--surface-gray-2);
}
@media (hover: hover) {
  .event:has(.time-off-mark):hover {
    background-color: var(--surface-gray-3);
  }
}
.event.active:has(.time-off-mark),
.event.active:has(.time-off-mark):hover {
  background-color: var(--surface-gray-3);
}
.event:has(.time-off-mark) :is(.event-title, .calendar-row-title) {
  color: var(--ink-gray-6);
}
.event:has(.time-off-mark) .event-subtitle,
.event .time-off-mark {
  color: var(--ink-gray-5);
}
/* The palm leads the name, on time off and on holidays and leave alike. */
.calendar-row span:has(> .time-off-mark, > .leading-mark) {
  order: -1;
  align-self: center;
}
</style>
