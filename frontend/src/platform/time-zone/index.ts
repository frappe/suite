import dayjs from 'dayjs/esm'
import timezone from 'dayjs/esm/plugin/timezone'
import utc from 'dayjs/esm/plugin/utc'
import { setConfig } from 'frappe-ui'
import { watchEffect } from 'vue'

import { useSession, type Session } from '@/platform/session'

dayjs.extend(utc)
dayjs.extend(timezone)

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
