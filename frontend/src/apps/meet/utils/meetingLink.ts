import { toast } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

export function redirectToLogin() {
  const path = window.location.pathname.startsWith('/meet')
    ? window.location.pathname
    : `/meet${window.location.pathname}`
  window.location.href = `/login?redirect-to=${encodeURIComponent(path)}`
}

export async function copyMeetingLink() {
  try {
    await navigator.clipboard.writeText(window.location.href)
    toast.success(__('Meeting link copied'))
  } catch {
    toast.error(__('Could not copy meeting link'))
  }
}
