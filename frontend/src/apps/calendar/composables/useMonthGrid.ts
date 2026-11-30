import { computed, toValue, type MaybeRefOrGetter } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'

export interface GridEvent {
  fromDate: string
  toDate: string
  color?: string
  isDeclined?: boolean
}

export interface GridDay {
  key: string
  date: dayjs.Dayjs
  inMonth: boolean
  isToday: boolean
  isSelected: boolean
  colors: string[]
}

const MAX_DOTS = 3

const dayColors = (events: GridEvent[], key: string) => {
  const colors: string[] = []
  for (const event of events) {
    if (event.isDeclined) continue
    if (event.fromDate > key || event.toDate < key) continue
    const color = event.color || 'green'
    if (!colors.includes(color) && colors.length < MAX_DOTS) colors.push(color)
  }
  return colors
}

export const monthDays = (
  month: MaybeRefOrGetter<number>,
  year: MaybeRefOrGetter<number>,
  events: MaybeRefOrGetter<GridEvent[]>,
  selectedKey: MaybeRefOrGetter<string> = '',
) =>
  computed<GridDay[]>(() => {
    const viewedMonth = toValue(month)
    const first = dayjs(new Date(toValue(year), viewedMonth, 1))
    const start = first.subtract(first.day(), 'day')
    return buildDays(start, 42, viewedMonth, toValue(events), toValue(selectedKey))
  })

const buildDays = (
  start: dayjs.Dayjs,
  count: number,
  month: number,
  events: GridEvent[],
  selectedKey: string,
): GridDay[] => {
  const today = dayjs().format('YYYY-MM-DD')
  return Array.from({ length: count }, (_, i) => {
    const date = start.add(i, 'day')
    const key = date.format('YYYY-MM-DD')
    return {
      key,
      date,
      inMonth: date.month() === month,
      isToday: key === today,
      isSelected: key === selectedKey,
      colors: dayColors(events, key),
    }
  })
}
