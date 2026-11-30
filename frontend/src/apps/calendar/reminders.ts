import { showReminder, type Reminder } from '@/platform/reminders'

export type EventReminder = Reminder

export const showEventReminder = (reminder: EventReminder, open: (path: string) => void) =>
  showReminder(reminder, open, '/assets/suite/calendar/images/logo.png', 'calendar')

export function requestAlertPermission(): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
  void Notification.requestPermission()
}
