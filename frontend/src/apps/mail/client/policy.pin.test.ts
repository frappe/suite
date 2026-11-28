import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it } from 'vitest'

import type { Operation } from '@/platform/transport'

import { registration } from './policy'

// How pinning a conversation changes a cached list before the server answers: the row reads pinned
// straight away, in the folder it was pinned in alone.
type Listed = { rows: { thread_id: string; pinned: number; view_mailbox?: string }[] }

const updateOf = () => {
  const policy = registration.policy(
    fromPartial<Operation>({
      id: 'act_on_conversations',
      kind: 'mutation',
      publicName: 'conversations.act',
    }),
  )
  if (!policy.effects || policy.effects === 'none' || !policy.effects.optimisticReads)
    throw new Error('Expected mutation cache effects')
  // SAFETY: the cache update hands back the data it was given, in the same shape.
  return policy.effects.optimisticReads.update as (
    input: unknown,
    query: unknown,
    data: unknown,
  ) => Listed
}

const list = {
  rows: [
    { thread_id: 't1', pinned: 0 },
    { thread_id: 't2', pinned: 0 },
  ],
}

it('marks the row pinned in the folder it is pinned in', () => {
  const { rows } = updateOf()(
    { account: 'a', thread_ids: ['t1'], action: 'pin', mailbox: 'inbox' },
    { account: 'a', mailbox: 'inbox' },
    list,
  )
  expect(rows.map((row) => row.pinned)).toEqual([1, 0])
})

it("leaves a list of another folder as it was: a pin is its own folder's", () => {
  const { rows } = updateOf()(
    { account: 'a', thread_ids: ['t1'], action: 'pin', mailbox: 'receipts' },
    { account: 'a', mailbox: 'inbox' },
    list,
  )
  expect(rows[0].pinned).toBe(0)
})

it('pins a merged list’s row by the folder it was listed from', () => {
  const merged = { rows: [{ thread_id: 't1', pinned: 0, view_mailbox: 'inbox-a' }] }
  const { rows } = updateOf()(
    { account: 'a', thread_ids: ['t1'], action: 'pin', mailbox: 'inbox-a' },
    { folder: 'inbox' },
    merged,
  )
  expect(rows[0].pinned).toBe(1)
})

it('leaves other conversations alone, and unpins by the same rule', () => {
  const pinned = {
    rows: [
      { ...list.rows[0], pinned: 1 },
      { ...list.rows[1], pinned: 1 },
    ],
  }
  const { rows } = updateOf()(
    { account: 'a', thread_ids: ['t1'], action: 'unpin', mailbox: 'inbox' },
    { account: 'a', mailbox: 'inbox' },
    pinned,
  )
  expect(rows.map((row) => row.pinned)).toEqual([0, 1])
})
