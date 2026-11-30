import { toast } from 'frappe-ui'
import { Check, Minus, X } from 'lucide-vue-next'

import { translate as __ } from '@/platform/translation'

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

export const raiseToast = (message: string, type = 'success') => {
  if (type === 'success') return toast.success(message)

  const div = document.createElement('div')
  div.innerHTML = message
  const text =
    div.textContent || div.innerText || __('Could not perform the action. Try again later.')
  toast.error(text)
}

export const locationUrl = (str: string): string | null => {
  if (typeof str !== 'string' || !str.trim()) return null
  str = str.trim()
  try {
    const url = new URL(/^https?:\/\//i.test(str) ? str : 'https://' + str)
    const parts = url.hostname.split('.')
    return parts.length >= 2 && parts.every((p) => p.length > 0) ? url.href : null
  } catch {
    return null
  }
}

export const newGuest = (email: string, name?: string | null) => ({
  email,
  _name: name ?? undefined,
  participation_status: 'NEEDS-ACTION',
  expect_reply: true,
  isNew: true,
})

export const getReorderedParticipants = (
  participants,
  organizerEmail,
  originalParticipants?: any[],
) => {
  const original = new Set(originalParticipants?.map((p) => p.email) || [])

  const organizer = participants.find((p) => p.email === organizerEmail)
  const rest = participants
    .filter((p) => p.email !== organizerEmail)
    .map((p) => ({ ...p, isOrganizer: false, isNew: !original.has(p.email) }))

  return organizer ? [{ ...organizer, isOrganizer: true }, ...rest] : rest
}

export const getMeetUrl = (url?: string) => {
  if (!url) return ''
  const value = url.replace(/\W+$/, '')

  try {
    const parsed = new URL(value, window.location.origin)
    const isRelative = !value.startsWith('http')
    if (
      parsed.pathname.startsWith('/meet/') &&
      (isRelative || parsed.origin === window.location.origin)
    )
      return parsed.pathname + parsed.search + parsed.hash
  } catch {
    return ''
  }

  return ''
}

export const participationStatusDisplay = (status?: string) => {
  if (status === 'ACCEPTED')
    return {
      icon: Check,
      name: 'lucide-check',
      theme: 'green' as const,
      class: 'bg-surface-green-1 text-ink-green-6',
    }
  if (status === 'TENTATIVE')
    return {
      icon: Minus,
      name: 'lucide-minus',
      theme: undefined,
      class: 'bg-surface-gray-1 text-ink-gray-6',
    }
  return {
    icon: X,
    name: 'lucide-x',
    theme: 'red' as const,
    class: 'bg-surface-red-1 text-ink-red-6',
  }
}
