import { normalizeTimezone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

export interface ZoneOption {
  value: string
  label: string
  description: string
}

export function lengthLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return __('{0} min', [String(rest)])
  if (!rest) return __('{0} hr', [String(hours)])
  return __('{0} hr {1} min', [String(hours), String(rest)])
}

/**
 * A date format that puts the day before the month ("Wed 16 Dec"), as the rest of Calendar does,
 * whatever the browser's locale. Times stay 12-hour.
 */
export function dayFirstFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-GB', { hourCycle: 'h12', ...options })
}

export function rangeLabel(start: string, minutes: number, zone: string): string {
  const from = new Date(start)
  const to = new Date(from.getTime() + minutes * 60_000)
  return dayFirstFormat({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zone,
  }).formatRange(from, to)
}

export function timeLabel(instant: string, zone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zone,
  }).format(new Date(instant))
}

export function zoneName(zone: string): string {
  return zone.replaceAll('_', ' ')
}

export function zoneOptions(current: string): ZoneOption[] {
  const zones = new Set([current, ...Intl.supportedValuesOf('timeZone').map(normalizeTimezone)])
  const now = new Date()
  return [...zones].sort().map((value) => ({
    value,
    label: zoneName(value),
    description: offsetLabel(value, now),
  }))
}

function offsetLabel(timeZone: string, at: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
  return parts.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value ?? ''
}
