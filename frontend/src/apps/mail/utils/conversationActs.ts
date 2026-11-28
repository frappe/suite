import { api, client, type InputOf, type OutputOf } from '@/api'
import type { Thread } from '@/apps/mail/types'
import { afterUndoing } from '@/apps/mail/utils'

type ActInput = InputOf<typeof api.mail.conversations.act>
export type ConversationAction = ActInput['action']
export type Acted = OutputOf<typeof api.mail.conversations.act>

/**
 * What an action on these rows names: their conversations, whose messages the server reaches (see
 * suite/mail/conversation_actions.py), or in a search the copies of the message each row found
 * (decision D4).
 */
export const actingOn = (
  view: string,
  rows: Pick<Thread, 'thread_id' | 'match_copies'>[],
): Pick<ActInput, 'thread_ids' | 'ids'> => {
  const thread_ids = rows.map((row) => row.thread_id)
  if (view !== 'search') return { thread_ids }
  return { thread_ids, ids: rows.flatMap((row) => (row.match_copies ?? []).map((copy) => copy.id)) }
}

/**
 * Acts on conversations, behind any Undo's inverse still to be sent (see afterUndoing). Answers what
 * it reached and the token that undoes it.
 */
export const actOnConversations = (input: ActInput) =>
  afterUndoing(() => client.mutation(api.mail.conversations.act, input))

/** Puts back what an action changed, each message as it was; nothing when it reached none. */
export const undoActed = (acted: Pick<Acted, 'undo'>) =>
  acted.undo
    ? client.mutation(api.mail.conversations.undo, { token: acted.undo })
    : Promise.resolve([])
