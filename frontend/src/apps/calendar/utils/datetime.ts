import dayjs from '@/apps/calendar/utils/dayjs'
import { userTimeZone } from '@/platform/time-zone'

const UTC_FORMAT = 'YYYY-MM-DDTHH:mm:ss[Z]'

type Dayjs = ReturnType<typeof dayjs>

export { userTimeZone }

export const inUserTimeZone = (value: string) => dayjs.utc(value).tz(userTimeZone())

export const formatDateTime = (value?: string | null, format = 'MMM D YYYY, h:mm A'): string =>
  value ? inUserTimeZone(value).format(format) : ''

export const draggedDuration = (from: string, to: string, zone = userTimeZone()): string => {
  const length = dayjs.duration(dayjs.tz(to, zone).diff(dayjs.tz(from, zone)))
  return dayjs
    .duration({ hours: Math.floor(length.asHours()), minutes: length.minutes() })
    .toISOString()
}

export const fromWallClock = (value?: string | null): string =>
  value ? dayjs.tz(value, userTimeZone()).utc().format(UTC_FORMAT) : ''

export const fromEventZone = (start: string, eventTimeZone?: string | null) =>
  eventTimeZone ? dayjs.tz(start, eventTimeZone).tz(userTimeZone()) : dayjs(start)

export const utcDayStart = (date?: string | null): string =>
  date ? dayjs.tz(date, userTimeZone()).startOf('day').utc().format(UTC_FORMAT) : ''

export const utcDayEnd = (date?: string | null): string =>
  date ? dayjs.tz(date, userTimeZone()).endOf('day').utc().format(UTC_FORMAT) : ''

const WALL_FORMAT = 'YYYY-MM-DD[T]HH:mm:ss'

const asWallClock = (moment: Dayjs) => dayjs.utc(moment.format(WALL_FORMAT))

export const shiftedMasterStart = (masterStart: string, opened: Dayjs, edited: Dayjs): string =>
  dayjs
    .utc(masterStart)
    .add(asWallClock(edited).diff(asWallClock(opened), 'minute'), 'minute')
    .format(WALL_FORMAT)
