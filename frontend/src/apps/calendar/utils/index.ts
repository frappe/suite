import { toast } from 'frappe-ui'

import type { DisplayParticipant } from '@/apps/calendar/types/doctypes'
import { htmlText } from '@/platform/htmlText'
import { translate as __ } from '@/platform/translation'

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

export const raiseToast = (message: string, type = 'success') => {
  if (type === 'success') return toast.success(message)

  toast.error(htmlText(message) || __('Could not perform the action. Try again later.'))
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
  participants: readonly DisplayParticipant[],
  organizerEmail: string,
  originalParticipants?: { email: string }[],
): DisplayParticipant[] => {
  const original = new Set(originalParticipants?.map((p) => p.email) || [])

  const organizer = participants.find((p) => p.email === organizerEmail)
  const rest = participants.flatMap((p) =>
    p.email === organizerEmail ? [] : [{ ...p, isOrganizer: false, isNew: !original.has(p.email) }],
  )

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
      icon: 'lucide-check',
      name: 'lucide-check',
      theme: 'green' as const,
      class: 'bg-surface-green-1 text-ink-green-6',
    }
  if (status === 'TENTATIVE')
    return {
      icon: 'lucide-minus',
      name: 'lucide-minus',
      theme: undefined,
      class: 'bg-surface-gray-1 text-ink-gray-6',
    }
  return {
    icon: 'lucide-x',
    name: 'lucide-x',
    theme: 'red' as const,
    class: 'bg-surface-red-1 text-ink-red-6',
  }
}
