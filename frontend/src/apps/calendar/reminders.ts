import { showReminderToast, showSystemReminder, type Reminder } from '@/platform/reminders'

export type EventReminder = Reminder

export function showEventReminder(reminder: EventReminder, open: (path: string) => void): void {
  showReminderToast(reminder, open)
  showSystemReminder(reminder, open, '/assets/suite/calendar/images/logo.png')
}

export function requestAlertPermission(): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
  void Notification.requestPermission()
}
