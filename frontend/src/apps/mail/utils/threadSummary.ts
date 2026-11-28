import type { Thread } from '@/apps/mail/types'

/** A conversation of nothing but drafts: nothing in it to star, file or read. */
export const onlyDrafts = (row: Pick<Thread, 'draft_ids' | 'message_count'>) =>
  !!row.message_count && row.draft_ids.length === row.message_count
