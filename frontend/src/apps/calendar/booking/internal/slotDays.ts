import dayjs from '@/apps/calendar/utils/dayjs'

export interface Month {
  year: number
  month: number
}

const dayKeyFormats = new Map<string, Intl.DateTimeFormat>()

export function dayKey(instant: Date | string, zone: string): string {
  let format = dayKeyFormats.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dayKeyFormats.set(zone, format)
  }
  return format.format(typeof instant === 'string' ? new Date(instant) : instant)
}

export function slotsByDay(slots: readonly string[], zone: string): Map<string, string[]> {
  const days = new Map<string, string[]>()
  for (const slot of slots) {
    const key = dayKey(slot, zone)
    const day = days.get(key)
    if (day) day.push(slot)
    else days.set(key, [slot])
  }
  return days
}

export function monthOf(key: string): Month {
  const [year, month] = key.split('-').map(Number)
  return { year, month: month - 1 }
}

export function addMonths({ year, month }: Month, months: number): Month {
  const date = new Date(Date.UTC(year, month + months, 1))
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() }
}

export function monthStart({ year, month }: Month, zone: string): string {
  const first = `${year}-${String(month + 1).padStart(2, '0')}-01T00:00:00`
  return dayjs.tz(first, zone).toISOString()
}

export interface SlotWindow {
  from: string
  to: string
}

export function monthWindow(month: Month, zone: string): SlotWindow {
  return { from: monthStart(month, zone), to: monthStart(addMonths(month, 1), zone) }
}
