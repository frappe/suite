import type { Dayjs } from 'dayjs/esm'

import dayjs from '@/apps/calendar/utils/dayjs'

const MONDAY = 1

const SUNDAY_REGIONS = new Set(
  'AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN IS JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW'.split(
    ' ',
  ),
)
const SATURDAY_REGIONS = new Set('AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY'.split(' '))
const FRIDAY_REGIONS = new Set(['MV'])

const regionWeekStart = (region = '') => {
  if (SUNDAY_REGIONS.has(region)) return 0
  if (SATURDAY_REGIONS.has(region)) return 6
  if (FRIDAY_REGIONS.has(region)) return 5
  return MONDAY
}

const firstDayOf = (info: unknown) =>
  typeof info === 'object' &&
  info !== null &&
  'firstDay' in info &&
  typeof info.firstDay === 'number'
    ? info.firstDay % 7
    : null

const weekInfoOf = (locale: Intl.Locale): unknown => {
  if (typeof locale.getWeekInfo === 'function') return locale.getWeekInfo()
  return 'weekInfo' in locale ? locale.weekInfo : null
}

const parse = (tag: string) => {
  try {
    return new Intl.Locale(tag)
  } catch {
    return null
  }
}

/**
 * The weekday a locale's week starts on, 0 for Sunday to 6 for Saturday.
 *
 * @param tag A BCP 47 tag such as `en-IN`; a tag without a region takes the
 *   region its language is most used in.
 */
export const localeWeekStart = (tag: string): number => {
  const locale = parse(tag)
  if (!locale) return MONDAY
  return firstDayOf(weekInfoOf(locale)) ?? regionWeekStart(locale.maximize().region)
}

export const weekStart = localeWeekStart(navigator.language)

export const weekColumn = (day: Dayjs) => (day.day() - weekStart + 7) % 7

export const startOfWeek = (day: Dayjs) => day.startOf('day').subtract(weekColumn(day), 'day')

export const weekdayInitials = () =>
  Array.from({ length: 7 }, (_, index) =>
    dayjs()
      .day((index + weekStart) % 7)
      .format('dd')
      .charAt(0),
  )
