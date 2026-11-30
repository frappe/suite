import type { ComposeMailData, DraftRecipient } from '@/apps/mail/types'

export type RecipientField = 'to' | 'cc' | 'bcc'

export const RECIPIENT_FIELDS: RecipientField[] = ['to', 'cc', 'bcc']

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export const moveRecipient = (
  draft: ComposeMailData,
  email: string,
  from: RecipientField,
  to: RecipientField,
) => {
  if (from === to) return

  const source = draft[from] ?? []
  const index = source.findIndex((recipient) => sameAddress(recipient.email, email))
  if (index === -1) return

  const [moved] = source.splice(index, 1)
  const target: DraftRecipient[] = (draft[to] ??= [])
  if (!target.some((recipient) => sameAddress(recipient.email, moved.email))) target.push(moved)
}
