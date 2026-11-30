export interface DsnRecipient {
  email: string
  action: string
  status: string
  diagnostic_code: string
  reason: string
  remote_mta: string
  will_retry_until: string
}

export interface DeliveryStatusReport {
  reporting_mta: string
  arrival_date: string
  original_envelope_id: string
  recipients: DsnRecipient[]
  sent_thread_id: string | null
  submission_id: string | null
}

const ACTION_PRIORITY = ['failed', 'delayed', 'delivered']

export const overallDsnAction = (recipients: DsnRecipient[]): string => {
  for (const action of ACTION_PRIORITY)
    if (recipients.some((recipient) => recipient.action === action)) return action
  return recipients[0]?.action || ''
}

export const serverResponse = (recipient: DsnRecipient): string =>
  recipient.reason || recipient.status
