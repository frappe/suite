const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

export function formatBytes(
  bytes: number,
  { roundUp = false, locale }: { roundUp?: boolean; locale?: string } = {},
): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  const scale = unit === 0 || value >= 100 ? 1 : 10
  let rounded = (roundUp ? Math.ceil(value * scale - 1e-9) : Math.round(value * scale)) / scale
  if (rounded >= 1024 && unit < UNITS.length - 1) {
    rounded = 1
    unit += 1
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(rounded)} ${UNITS[unit]}`
}

export function formatModified(value: string | null, now = new Date()): string {
  const date = parseDate(value)
  if (!date) return value ?? '—'
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  const days = calendarDaysBetween(date, now)
  if (days === 0 && minutes >= 0) {
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes} min ago`
    return `${Math.floor(minutes / 60)} hr ago`
  }
  if (days === 1) return 'Yesterday'
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat(
    undefined,
    sameYear ? { month: 'short', day: 'numeric' } : { dateStyle: 'medium' },
  ).format(date)
}

export function formatDate(value: string | null): string {
  const date = parseDate(value)
  if (!date) return value ?? '—'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    date,
  )
}

function calendarDaysBetween(from: Date, to: Date): number {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  return Math.round((end.getTime() - start.getTime()) / 86_400_000)
}

function parseDate(value: string | null): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}
