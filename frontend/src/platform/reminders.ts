import { toast } from 'frappe-ui'
import { h } from 'vue'

import { translate as __ } from '@/platform/translation'

export interface Reminder {
  title: string
  body: string
  path: string
}

export function showReminderToast(reminder: Reminder, open: (path: string) => void): void {
  toast.message(reminder.title, {
    icon: () => h('span', { class: 'lucide-bell size-4' }),
    description: reminder.body,
    duration: 15_000,
    action: { label: __('Open'), onClick: () => open(reminder.path) },
  })
}

const pushReaches = async (app: string) => {
  const registration = await navigator.serviceWorker
    ?.getRegistration(`/${app}`)
    .catch(() => undefined)
  return !!(await registration?.pushManager?.getSubscription().catch(() => null))
}

export async function showReminder(
  reminder: Reminder,
  open: (path: string) => void,
  icon: string,
  app: 'mail' | 'calendar',
): Promise<void> {
  showReminderToast(reminder, open)
  if (!(await pushReaches(app))) showSystemReminder(reminder, open, icon)
}

export function showSystemReminder(
  reminder: Reminder,
  open: (path: string) => void,
  icon: string,
): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  const notification = new Notification(reminder.title, {
    body: reminder.body,
    tag: reminder.path,
    icon,
  })
  notification.onclick = () => {
    window.focus()
    open(reminder.path)
    notification.close()
  }
}
