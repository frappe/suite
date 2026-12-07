import dayjs from 'dayjs/esm'
import timezone from 'dayjs/esm/plugin/timezone'
import utc from 'dayjs/esm/plugin/utc'
import { setConfig } from 'frappe-ui'
import { watchEffect } from 'vue'

import { useSession, type Session } from '@/platform/session'

dayjs.extend(utc)
dayjs.extend(timezone)

const RENAMED_ZONES = new Map<string, string>(
  Object.entries({
    'Asia/Calcutta': 'Asia/Kolkata',
    'Asia/Katmandu': 'Asia/Kathmandu',
    'Asia/Rangoon': 'Asia/Yangon',
    'Asia/Saigon': 'Asia/Ho_Chi_Minh',
    'America/Godthab': 'America/Nuuk',
    'Atlantic/Faeroe': 'Atlantic/Faroe',
    'Europe/Kiev': 'Europe/Kyiv',
  }),
)

export function normalizeTimezone(zone: string): string {
  return RENAMED_ZONES.get(zone) ?? zone
}

export function detectTimezone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return normalizeTimezone(zone)
}

export function userTimeZone(session: Session = useSession()): string {
  return session.user.value?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function installUserTimeZone(session: Session = useSession()): void {
  watchEffect(() => {
    const zone = userTimeZone(session)
    dayjs.tz.setDefault(zone)
    setConfig('systemTimezone', zone)
    setConfig('localTimezone', zone)
  })
}
