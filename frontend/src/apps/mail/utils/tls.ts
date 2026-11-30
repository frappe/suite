import type { api, OutputOf } from '@/api'

export type TlsTotals = OutputOf<typeof api.mail.admin.tls.summary>['totals']
export type TlsReportRow = OutputOf<typeof api.mail.admin.tls.list>['items'][number]
export type TlsSummary = OutputOf<typeof api.mail.admin.tls.summary>
export type TlsPolicy = OutputOf<typeof api.mail.admin.tls.get>['policies'][number]
export type TlsFailure = OutputOf<typeof api.mail.admin.tls.get>['failures'][number]
export type TlsFailureType = OutputOf<typeof api.mail.admin.tls.summary>['failures'][number]

const RESULT_TYPES = new Map<string, string>([
  ['starttls-not-supported', __('STARTTLS not offered')],
  ['certificate-host-mismatch', __('Certificate name mismatch')],
  ['certificate-expired', __('Certificate expired')],
  ['certificate-not-trusted', __('Certificate not trusted')],
  ['validation-failure', __('Validation failure')],
  ['tlsa-invalid', __('Invalid TLSA record')],
  ['dnssec-invalid', __('DNSSEC validation failed')],
  ['dane-required', __('DANE required but missing')],
  ['sts-policy-fetch-error', __('MTA-STS policy unreachable')],
  ['sts-policy-invalid', __('Invalid MTA-STS policy')],
  ['sts-webpki-invalid', __('MTA-STS certificate invalid')],
])

const POLICY_TYPES = new Map<string, string>([
  ['sts', __('MTA-STS')],
  ['tlsa', __('DANE')],
  ['no-policy-found', __('No policy')],
])

export const resultTypeLabel = (type?: string | null) =>
  (type && RESULT_TYPES.get(type)) || type || __('Other')

export const policyTypeLabel = (type?: string | null) =>
  (type && POLICY_TYPES.get(type)) || type || __('Other')
