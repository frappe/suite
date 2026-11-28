import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it } from 'vitest'

import type { Operation } from '@/platform/transport'

import { registration } from './policy'

// How a filing changes a cached list before the server answers: the conversation's rows leave the
// list it names as left, and every other list keeps them until it is read again.
const updateOf = (id = 'file_mails', publicName = 'messages.file') => {
  const policy = registration.policy(fromPartial<Operation>({ id, kind: 'mutation', publicName }))
  if (!policy.effects || policy.effects === 'none' || !policy.effects.optimisticReads)
    throw new Error('Expected mutation cache effects')
  return policy.effects.optimisticReads.update
}

const list = { rows: [{ id: 'q' }, { id: 'other' }] }
const archived = { account: 'a', ids: ['q', 'r'], action: 'archive', leaves: 'inbox' }

it('takes an archived conversation off the Inbox at once', () => {
  const update = updateOf()
  expect(update(archived, { account: 'a', mailbox: 'inbox' }, list)).toEqual({
    rows: [{ id: 'other' }],
  })
})

it('leaves it on a list it did not leave, such as a folder of yours', () => {
  const update = updateOf()
  expect(update(archived, { account: 'a', mailbox: 'projects' }, list)).toBeUndefined()
  expect(
    update({ ...archived, leaves: null }, { account: 'a', mailbox: 'inbox' }, list),
  ).toBeUndefined()
})

it('shows a conversation that stays on the list in the folders it is filed into', () => {
  const update = updateOf()
  const archive = { mailbox: 'Archive', mailbox_id: 'archive', mailbox_name: 'Archive' }
  const kept = { account: 'a', ids: ['q', 'r'], action: 'archive', shows: { q: [archive] } }
  expect(update(kept, { account: 'a', mailbox: 'sent' }, list)).toEqual({
    rows: [{ id: 'q', mailboxes: [archive] }, { id: 'other' }],
  })
})

const snoozeUpdate = () => updateOf('snooze_mails', 'messages.snooze')

it('takes a snoozed conversation off the list it left, and no other', () => {
  const update = snoozeUpdate()
  const snoozed = { account: 'a', ids: ['q', 'r'], until: '2026-11-06T09:00:00Z', leaves: 'inbox' }

  expect(update(snoozed, { account: 'a', mailbox: 'inbox' }, list)).toEqual({
    rows: [{ id: 'other' }],
  })
  expect(update(snoozed, { account: 'a', mailbox: 'projects' }, list)).toBeUndefined()
})

it('keeps the row when only the time changes, in Snoozed', () => {
  const update = snoozeUpdate()
  const again = { account: 'a', ids: ['q'], until: '2026-11-06T09:00:00Z', leaves: null }

  expect(update(again, { account: 'a', mailbox: 'snoozed' }, list)).toBeUndefined()
})

// A conversation named by its thread (see conversation_actions.py) leaves the list it is said to
// leave, on the click, and stays on every other until that is read again.
it('takes a conversation an action names off the list it leaves, and no other', () => {
  const update = updateOf('act_on_conversations', 'conversations.act')
  const rows = { rows: [{ thread_id: 't1' }, { thread_id: 't2' }] }
  const archive = { account: 'a', thread_ids: ['t1'], action: 'archive', leaves: 'inbox' }
  expect(update(archive, { account: 'a', mailbox: 'inbox' }, rows)).toEqual({
    rows: [{ thread_id: 't2' }],
  })
  expect(update(archive, { account: 'a', mailbox: 'projects' }, rows)).toEqual(rows)
  expect(update({ ...archive, leaves: null }, { account: 'a', mailbox: 'inbox' }, rows)).toEqual(
    rows,
  )
})
