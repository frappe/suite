import { reactive } from 'vue'

import { findQuoteRoots } from '@/apps/mail/utils/quotedContent'

interface DraftInList {
  id: string
  preview: string
  shown: number
}

const drafts = reactive(new Map<string, DraftInList>())
let saves = 0

const key = (account: string, threadId: string) => `${account}|${threadId}`

const previewOf = (html: string) => {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const br of doc.querySelectorAll('br')) br.replaceWith(' ')
  for (const block of doc.querySelectorAll('p, div, li, h1, h2, h3, blockquote')) block.append(' ')
  const text = (root: Node) => (root.textContent ?? '').replace(/\s+/g, ' ').trim()
  const whole = text(doc.body)
  findQuoteRoots(doc).forEach((quote) => quote.remove())
  return text(doc.body) || whole
}

export const showDraftInList = (account: string, threadId: string, id: string, html: string) =>
  drafts.set(key(account, threadId), { id, preview: previewOf(html), shown: ++saves })

export const forgetDraftInList = (account: string, threadId: string) =>
  drafts.delete(key(account, threadId))

interface Row {
  id: string
  thread_id: string
  messages?: readonly { id: string }[]
}

export const beginListRead = () => {
  const began = saves
  return (rows: readonly (Row & { account: string })[]) =>
    rows.forEach((row) => {
      const conversation = key(row.account, row.thread_id)
      const draft = drafts.get(conversation)
      if (draft && draft.shown <= began) drafts.delete(conversation)
    })
}

export const draftInList = (account: string, row: Row): DraftInList | undefined => {
  const draft = drafts.get(key(account, row.thread_id))
  if (!draft || row.id === draft.id || row.messages?.some((m) => m.id === draft.id))
    return undefined
  return draft
}
