import { shallowReactive } from 'vue'

import { api, client, type InputOf, type OutputOf } from '@/api'
import type { Attachment, Mail, Mailbox, MailCopy } from '@/apps/mail/types'

export type OpenedConversation = OutputOf<typeof api.mail.threads.open>
export type IndexEntry = OpenedConversation['index'][number]
export type MessageContent = OpenedConversation['messages'][number]
type CopyEntry = NonNullable<IndexEntry['duplicates']>[number]

export const READ_LIMIT = 50

export const contents = shallowReactive(new Map<string, MessageContent>())

const nameOf = (account: string, id: string) => `${account}|${id}`

export const holdsContent = (account: string, id: string): boolean =>
  contents.has(nameOf(account, id))

export const keepContents = (account: string, read: readonly MessageContent[]) => {
  for (const content of read) {
    const name = nameOf(account, content.id)
    if (contents.get(name)?.clipped === 0 && content.clipped) continue
    contents.set(name, content)
  }
}

const inFlight = new Map<string, Promise<void>>()

export const readContents = async (
  account: string,
  ids: readonly string[],
  { full = false }: { full?: boolean } = {},
): Promise<void> => {
  const wanted = ids.filter((id) => {
    const held = contents.get(nameOf(account, id))
    return !held || (full && held.clipped)
  })
  const waits = wanted.flatMap((id) => {
    const flight = inFlight.get(nameOf(account, id) + (full ? ':full' : ''))
    return flight ? [flight] : []
  })
  const asked = wanted.filter((id) => !inFlight.has(nameOf(account, id) + (full ? ':full' : '')))
  for (let start = 0; start < asked.length; start += READ_LIMIT) {
    const batch = asked.slice(start, start + READ_LIMIT)
    const input: InputOf<typeof api.mail.messages.read> = { account, ids: batch, full }
    const flight = client
      .query(api.mail.messages.read, input)
      .then((read) => keepContents(account, read))
      .finally(() =>
        batch.forEach((id) => inFlight.delete(nameOf(account, id) + (full ? ':full' : ''))),
      )
    batch.forEach((id) => inFlight.set(nameOf(account, id) + (full ? ':full' : ''), flight))
    waits.push(flight)
  }
  await Promise.all(waits)
}

const folders = (account: string, ids: readonly string[], names: Map<string, string>): Mailbox[] =>
  ids.map((id) => ({
    mailbox: nameOf(account, id),
    mailbox_id: id,
    mailbox_name: names.get(id) ?? '',
  }))

const copyOf = (
  account: string,
  threadId: string,
  copy: CopyEntry,
  names: Map<string, string>,
): MailCopy => ({
  name: nameOf(account, copy.id),
  id: copy.id,
  thread_id: threadId,
  from_name: '',
  from_email: '',
  received_at: copy.received_at,
  mailboxes: folders(account, copy.mailbox_ids, names),
  seen: copy.seen,
  junk: copy.junk,
  flagged: copy.flagged,
  draft: copy.draft,
})

const attachmentOf = (value: MessageContent['attachments'][number]): Attachment => ({
  ...value,
  filename: value.filename ?? '',
  disposition: value.disposition ?? '',
  cid: value.cid ?? '',
  file_url: null,
})

const fromContent = (content: MessageContent | undefined) => ({
  message_id: content?.message_id ?? '',
  in_reply_to: content?.in_reply_to ?? null,
  from_name: content?.from_name ?? '',
  from_email: content?.from_email ?? '',
  subject: content?.subject ?? '',
  preview: content?.preview ?? '',
  html_body: content?.html_body ?? '',
  text_body: content?.text_body ?? '',
  recipients: content?.recipients.map((recipient) => ({ ...recipient })) ?? [],
  reply_to:
    content?.reply_to.map((address) => ({
      ...address,
      display_name: address.display_name ?? '',
    })) ?? [],
  attachments: content?.attachments.map(attachmentOf) ?? [],
  dsn_blob_id: content?.dsn_blob_id ?? null,
  cannot_react: content?.cannot_react,
  mailing_list: content?.mailing_list,
  user_image: content?.user_image ?? undefined,
  has_body: content ? (1 as const) : (0 as const),
  clipped: content?.clipped ?? 0,
})

export const mailOf = (
  account: string,
  threadId: string,
  entry: IndexEntry,
  names: Map<string, string>,
): Mail => ({
  name: contents.get(nameOf(account, entry.id))?.name || nameOf(account, entry.id),
  id: entry.id,
  thread_id: threadId,
  received_at: entry.received_at,
  draft: entry.draft,
  flagged: entry.flagged,
  seen: entry.seen,
  junk: entry.junk,
  unscreened: entry.unscreened,
  pinned_in: entry.pinned_in ?? [],
  mailboxes: folders(account, entry.mailbox_ids, names),
  duplicates: entry.duplicates?.map((copy) => copyOf(account, threadId, copy, names)),
  reactions: entry.reactions,
  ...fromContent(contents.get(nameOf(account, entry.id))),
})

export const fillContent = (account: string, mail: Mail): void => {
  if (mail.has_body !== 0 && !mail.clipped) return
  const content = contents.get(nameOf(account, mail.id))
  if (!content || (mail.has_body !== 0 && content.clipped)) return
  Object.assign(mail, fromContent(content))
}

export type OpenInput = InputOf<typeof api.mail.threads.open>

const PREFETCH_AT_ONCE = 2
const PREFETCH_WAITING = 8
const prefetching = new Set<string>()
const waiting = new Map<string, OpenInput>()
const prefetchKey = (input: OpenInput) => `${input.account}|${input.thread_id}|${input.view ?? ''}`

const savesData = () =>
  // SAFETY: `connection` is the Network Information API, which only some browsers have; it is read only where it is there.
  !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData

const nextPrefetch = () => {
  for (const [key, input] of waiting) {
    if (prefetching.size >= PREFETCH_AT_ONCE) return
    waiting.delete(key)
    prefetching.add(key)
    client
      .query(api.mail.threads.open, input, { cache: 'prefer' })
      .then((opened) => keepContents(input.account, opened.messages))
      .catch(() => {})
      .finally(() => {
        prefetching.delete(key)
        nextPrefetch()
      })
  }
}

export const prefetchConversation = (input: OpenInput): void => {
  const key = prefetchKey(input)
  if (savesData() || prefetching.has(key)) return
  waiting.delete(key)
  waiting.set(key, input)
  while (waiting.size > PREFETCH_WAITING) waiting.delete(waiting.keys().next().value!)
  nextPrefetch()
}
