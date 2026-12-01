import { showReminder, type Reminder } from '@/platform/reminders'

const ICON = '/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png'

export const showMailReminder = (reminder: Reminder, open: (path: string) => void) =>
  showReminder(reminder, open, ICON, 'mail')
