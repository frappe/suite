import { showReminder, type Reminder } from '@/platform/reminders'

const ICON = '/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png'

/** Tells the reader in the open tab that mail has come back, and on the OS if nothing else will. */
export const showMailReminder = (reminder: Reminder, open: (path: string) => void) =>
  showReminder(reminder, open, ICON)
