import { showReminderToast, showSystemReminder, type Reminder } from '@/platform/reminders'

const ICON = '/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png'

const pushReaches = async () => {
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
  return !!(await registration?.pushManager?.getSubscription().catch(() => null))
}

export async function showMailReminder(reminder: Reminder, open: (path: string) => void) {
  showReminderToast(reminder, open)
  if (!(await pushReaches())) showSystemReminder(reminder, open, ICON)
}
