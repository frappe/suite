import type { api, OutputOf } from '@/api'
import type { BadgeTheme } from '@/apps/mail/utils/reports'

export type DmarcTotals = OutputOf<typeof api.mail.admin.dmarc.summary>['totals']
export type DmarcReportRow = OutputOf<typeof api.mail.admin.dmarc.list>['items'][number]
export type DmarcSummary = OutputOf<typeof api.mail.admin.dmarc.summary>
export type DmarcPolicy = OutputOf<typeof api.mail.admin.dmarc.get>['policy']
export type DmarcRecord = OutputOf<typeof api.mail.admin.dmarc.get>['records'][number]

interface DmarcBadge {
  label: string
  theme: BadgeTheme
}

export const resultBadge = (result?: string | null): DmarcBadge => {
  const value = (result || '').toLowerCase()
  if (value === 'pass') return { label: __('Pass'), theme: 'green' }
  if (value === 'fail') return { label: __('Fail'), theme: 'red' }
  return { label: result || __('None'), theme: 'gray' }
}

export const dispositionBadge = (disposition?: string | null): DmarcBadge => {
  const value = (disposition || '').toLowerCase()
  if (value === 'reject') return { label: __('Rejected'), theme: 'red' }
  if (value === 'quarantine') return { label: __('Quarantined'), theme: 'amber' }
  if (value === 'none' || value === 'pass' || !value)
    return { label: __('Delivered'), theme: 'green' }
  return { label: disposition || __('None'), theme: 'gray' }
}
