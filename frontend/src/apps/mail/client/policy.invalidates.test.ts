import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { expect, it } from 'vitest'

import type { Operation } from '@/platform/transport'

import { registration } from './policy'

// What a write to mail has read again once it lands, through the policy every caller gets.
const readAgainAfter = (id: string, publicName: string, input: Record<string, unknown> = {}) => {
  const policy = registration.policy(fromPartial<Operation>({ id, kind: 'mutation', publicName }))
  if (
    !policy.effects ||
    policy.effects === 'none' ||
    typeof policy.effects.invalidates !== 'function'
  )
    throw new Error('Expected mutation cache effects')
  return policy.effects.invalidates({ account: 'a', ...input })
}

const LIST = 'mail.get_threads'
const COUNT = 'mail.get_mailboxes'

it('reading mail moves only the unread counts: the rows already say so', () => {
  const read = readAgainAfter('set_mails_seen', 'messages.seen')
  expect(read).toContain(COUNT)
  expect(read).toContain('mail.get_tab_counts')
  expect(read).not.toContain(LIST)
  expect(read).not.toContain('mail.get_contacts')
})

it('starring a conversation reads nothing again: the rows show the star, and nothing counts them', () => {
  expect(readAgainAfter('act_on_conversations', 'conversations.act', { action: 'star' })).toEqual(
    [],
  )
  expect(
    readAgainAfter('act_on_conversations', 'conversations.act', { action: 'read' }),
  ).not.toContain(LIST)
})

it('a star on a message of the open conversation reads the lists again: only they know the rest', () => {
  expect(readAgainAfter('set_flagged', 'messages.flag')).toContain(LIST)
})

it('saving a draft reads nothing again but a new draft’s count', () => {
  expect(readAgainAfter('update_draft_mail', 'messages.updateDraft', { id: 'd' })).toEqual([])
  expect(readAgainAfter('create_mail', 'messages.create', { save_as_draft: true })).toEqual([COUNT])
})

it('sending reads the lists, the Outbox and the people it went to', () => {
  for (const read of [
    readAgainAfter('create_mail', 'messages.create'),
    readAgainAfter('update_draft_mail', 'messages.updateDraft', { id: 'd', submit: true }),
  ]) {
    expect(read).toEqual(
      expect.arrayContaining([LIST, COUNT, 'mail.get_submissions', 'mail.get_email_suggestions']),
    )
  }
})

it('filing reads the lists and counts, and the senders only when it decides on one', () => {
  const archived = readAgainAfter('file_mails', 'messages.file', { action: 'archive' })
  expect(archived).toEqual(expect.arrayContaining([LIST, COUNT]))
  expect(archived).not.toContain('mail.get_screened_addresses')
  expect(archived).not.toContain('mail.get_submissions')

  const junked = readAgainAfter('file_mails', 'messages.file', {
    action: 'junk',
    screen_action: 'Spam',
  })
  expect(junked).toContain('mail.get_screened_addresses')
})

const actUpdate = () => {
  const policy = registration.policy(
    fromPartial<Operation>({
      id: 'act_on_conversations',
      kind: 'mutation',
      publicName: 'conversations.act',
    }),
  )
  if (!policy.effects || policy.effects === 'none' || !policy.effects.optimisticReads)
    throw new Error('Expected mutation cache effects')
  return policy.effects.optimisticReads.update
}

it('unstarring in Starred takes the conversation off the list at once: no star is left on it', () => {
  const update = actUpdate()
  const list = {
    rows: [
      { thread_id: 'q', flagged: 1 },
      { thread_id: 's', flagged: 1 },
    ],
  }
  const unstar = (query: Record<string, unknown>) =>
    fromAny<typeof list, unknown>(
      update(
        { account: 'a', thread_ids: ['q'], action: 'unstar' },
        { account: 'a', ...query },
        list,
      ),
    ).rows

  expect(unstar({ mailbox: 'starred' }).map((row) => row.thread_id)).toEqual(['s'])
  // Anywhere else the row only loses its star.
  expect(unstar({ mailbox: 'inbox' })).toEqual([
    { thread_id: 'q', flagged: 0 },
    { thread_id: 's', flagged: 1 },
  ])
  // A list filtered to starred mail lets it go too, as the Starred folder does.
  expect(unstar({ mailbox: 'inbox', filter_by: 'starred' }).map((row) => row.thread_id)).toEqual([
    's',
  ])
  // Also filtered to unread, it stays until the list changes, as a read one does.
  expect(
    unstar({ mailbox: 'inbox', filter_by: 'unread,starred' }).map((row) => row.thread_id),
  ).toEqual(['q', 's'])
})

it('starring a conversation stars its row, and no other account’s row of the same id', () => {
  const update = actUpdate()
  const list = {
    rows: [
      { thread_id: 'q', account: 'a', flagged: 0 },
      { thread_id: 'q', account: 'b', flagged: 0 },
    ],
  }
  const after = fromAny<typeof list, unknown>(
    update({ account: 'a', thread_ids: ['q'], action: 'star' }, { folder: 'inbox' }, list),
  )
  expect(after.rows.map((row) => row.flagged)).toEqual([1, 0])
})

it('a star on one conversation leaves every other conversation’s star alone', () => {
  const policy = registration.policy(
    fromPartial<Operation>({
      id: 'set_flagged',
      kind: 'mutation',
      publicName: 'messages.flag',
    }),
  )
  if (!policy.effects || policy.effects === 'none' || !policy.effects.optimisticReads)
    throw new Error('Expected mutation cache effects')
  // Starred on the server by a hidden copy the list shows no star for.
  const other = {
    id: 'x',
    flagged: 1,
    messages: [{ id: 'x', flagged: 0, duplicates: [{ id: 'y', flagged: 1 }] }],
  }
  const list = { rows: [{ id: 'n', flagged: 0, messages: [{ id: 'n', flagged: 0 }] }, other] }
  const after = fromAny<typeof list, unknown>(
    policy.effects.optimisticReads.update(
      { account: 'a', ids: ['n'], flagged: true },
      { account: 'a', mailbox: 'inbox' },
      list,
    ),
  )
  expect(after.rows.map((row) => row.flagged)).toEqual([1, 1])
})

it('a star cleared from every copy stays cleared, however many writes it took', () => {
  const policy = registration.policy(
    fromPartial<Operation>({
      id: 'set_flagged',
      kind: 'mutation',
      publicName: 'messages.flag',
    }),
  )
  if (!policy.effects || policy.effects === 'none' || !policy.effects.optimisticReads)
    throw new Error('Expected mutation cache effects')
  const update = policy.effects.optimisticReads.update
  const unstar = (ids: string[], data: unknown) =>
    update({ account: 'a', ids, flagged: false }, { account: 'a', mailbox: 'inbox' }, data)
  // `o` is starred, and so is `c`, its copy; `n` too.
  const list = {
    rows: [
      {
        id: 'n',
        flagged: 1,
        messages: [
          { id: 'o', flagged: 1, duplicates: [{ id: 'c', flagged: 1 }] },
          { id: 'n', flagged: 1 },
        ],
      },
    ],
  }
  const after = fromAny<typeof list, unknown>(unstar(['n'], unstar(['o', 'c'], list)))
  expect(after.rows[0].flagged).toBe(0)
})

it('a reminder set, ended or asked for with a send is read again where the thread shows it', () => {
  for (const read of [
    readAgainAfter('remind_if_no_reply', 'messages.remindIfNoReply'),
    readAgainAfter('cancel_reply_reminder', 'messages.cancelReplyReminder'),
    readAgainAfter('create_mail', 'messages.create'),
  ])
    expect(read).toContain('mail.get_reply_reminder')
  expect(readAgainAfter('pin_mails', 'messages.pin')).not.toContain('mail.get_reply_reminder')
})

it('editing a signature reads the identities again, which carry its copies', () => {
  const policy = registration.policy(
    fromPartial<Operation>({
      id: 'update_signature',
      kind: 'mutation',
      publicName: 'signatures.update',
    }),
  )
  expect(policy.effects).toMatchObject({
    invalidates: expect.arrayContaining(['mail.signatures', 'mail.get_identities']),
  })
})
it('saving an address reads the signatures again, which list the addresses linked to them', () => {
  const policy = registration.policy(
    fromPartial<Operation>({
      id: 'save_identity',
      kind: 'mutation',
      publicName: 'identities.save',
    }),
  )
  expect(policy.effects).toMatchObject({
    invalidates: expect.arrayContaining(['mail.signatures', 'mail.get_identities']),
  })
})
