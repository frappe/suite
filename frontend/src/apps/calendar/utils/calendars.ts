export type CalendarRow = {
  name: string
  account: string
  id: string
  _name: string
  color?: string | null
  default: 0 | 1
  visible: 0 | 1
  may_write_all: 0 | 1
  may_delete: 0 | 1
}

export const calendarsByOwner = <T extends Pick<CalendarRow, 'account'>>(
  calendars: readonly T[],
  account: string,
) => ({
  own: calendars.filter((calendar) => calendar.account === account),
  shared: calendars.filter((calendar) => calendar.account !== account && !isFromFrappe(calendar)),
  frappe: calendars.filter(isFromFrappe),
})

export const calendarLabel = (calendar: { _name?: string }) => {
  const match = /^(.*?)\s*\(([^()]*@[^()]*)\)$/.exec(calendar._name || '')
  return match ? { label: match[1], email: match[2] } : { label: calendar._name ?? '', email: '' }
}

export const EXTERNAL_ACCOUNT = 'external'
export const FRAPPE_ACCOUNT = 'frappe'
export const FRAPPE_HOLIDAYS = 'holidays'
export const FRAPPE_LEAVE = 'leave'

export const isFromFrappe = (row: { account?: string }) => row.account === FRAPPE_ACCOUNT

export const drawnAsDraft = (event: {
  account?: string
  draft?: unknown
  status?: string | null
}) => !!event.draft || (isFromFrappe(event) && event.status === 'Tentative')

const isSourceAccount = (account: string) =>
  account === EXTERNAL_ACCOUNT || account === FRAPPE_ACCOUNT

export type SharedVisibility = Record<string, 0 | 1>

export const carriedVisibility = (
  calendars: CalendarRow[],
  hidden: string[],
  chosen: SharedVisibility,
) => ({
  ...Object.fromEntries(
    calendars.flatMap((cal) =>
      cal.may_write_all || isSourceAccount(cal.account)
        ? []
        : [[cal.name, hidden.includes(cal.name) ? (0 as const) : (1 as const)]],
    ),
  ),
  ...chosen,
})

export const onShownCalendar = (calendars: CalendarRow[] | undefined) => {
  const shown = new Set(calendars?.filter((cal) => cal.visible).map((cal) => cal.name))
  return (event: { calendars: readonly ({ calendar: string } | string)[] }): boolean =>
    event.calendars.some((c) => shown.has(typeof c === 'string' ? c : c.calendar))
}

export const CALENDAR_COLORS = [
  { name: 'green', hex: '#30a66d' },
  { name: 'blue', hex: '#0289f7' },
  { name: 'violet', hex: '#6846e3' },
  { name: 'amber', hex: '#db7706' },
  { name: 'pink', hex: '#e34aa6' },
  { name: 'cyan', hex: '#3bbde5' },
  { name: 'orange', hex: '#e86c13' },
] as const

const PALETTE = CALENDAR_COLORS.map(({ name }) => name)

export const calendarColor = (calendars: CalendarRow[] | undefined, name: string): string => {
  const index = calendars?.findIndex((cal) => cal.name === name) ?? -1
  return calendars?.[index]?.color || PALETTE[Math.max(index, 0) % PALETTE.length]
}

export const defaultCalendar = (calendars: CalendarRow[] | undefined): CalendarRow | undefined => {
  const writable = calendars?.filter((cal) => cal.may_write_all)
  return writable?.find((cal) => cal.default) ?? writable?.[0]
}

export function isDeletableCalendar(calendar: CalendarRow) {
  return !calendar.default && !!calendar.may_delete
}

export const destinationOptions = <T extends { value: string; writable: boolean }>(
  options: T[],
  current?: string,
): T[] => options.filter((option) => option.writable || option.value === current)

export const canEditEvent = (
  event: { calendars?: { calendar: string }[] },
  calendars: CalendarRow[] | undefined,
): boolean => {
  const rows = (event.calendars ?? []).map((c) => calendars?.find((cal) => cal.name === c.calendar))
  return !rows.length || rows.some((row) => !row || row.may_write_all)
}
