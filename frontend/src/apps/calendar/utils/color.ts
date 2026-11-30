import { CalendarColorMap } from 'frappe-ui/experimental'

import { CALENDAR_COLORS } from '@/apps/calendar/utils/calendars'

const NAME_BY_HEX: Record<string, string> = Object.fromEntries(
  CALENDAR_COLORS.map(({ name, hex }) => [hex, name]),
)

export const eventColor = (color?: string): string => {
  const named = color ? CalendarColorMap[NAME_BY_HEX[color.toLowerCase()] ?? color] : undefined
  if (named) return named.color
  if (color && /^(#|rgb|hsl|oklch|var\()/i.test(color)) return color
  return CalendarColorMap.green.color
}
