import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, expect, it } from 'vitest'

import { useDiscardingDrafts } from './composables'

const { holdDraft, releaseDraft, isDiscarding, withoutHeldDrafts } = useDiscardingDrafts()

// A reply draft under the mail it answers, as a row lists it.
const conversation = { draft_ids: ['reply'], message_count: 2 }

afterEach(() => {
  releaseDraft('reply')
  releaseDraft('second')
})

it('drops a Drafts row once its draft is discarded, though it also carries the mail it answers', () => {
  holdDraft('reply')
  expect(isDiscarding(conversation, { inDrafts: true })).toBe(true)
})

it('keeps the conversation elsewhere, where it is listed for the mail it answers', () => {
  holdDraft('reply')
  expect(isDiscarding(conversation)).toBe(false)
})

it('drops a conversation of nothing but the discarded draft everywhere', () => {
  holdDraft('reply')
  expect(isDiscarding({ draft_ids: ['reply'], message_count: 1 })).toBe(true)
})

it('keeps a Drafts row while one of its drafts is still there', () => {
  holdDraft('reply')
  const twoDrafts = { draft_ids: ['reply', 'second'], message_count: 3 }
  expect(isDiscarding(twoDrafts, { inDrafts: true })).toBe(false)
})

it('keeps a row nothing is being discarded from', () => {
  expect(isDiscarding(conversation, { inDrafts: true })).toBe(false)
})

// A conversation in Inbox whose newest message is a reply draft: the row reads off the draft, and
// names what it reads as without it (see before_draft in serialize_thread).
const inboxRow = () =>
  fromPartial<Parameters<typeof withoutHeldDrafts>[0]>({
    id: 'original',
    draft: 1,
    preview: 'my reply',
    from_name: 'Me',
    from_email: 'me@example.com',
    recipients: [],
    draft_ids: ['reply'],
    message_count: 2,
    before_draft: {
      preview: 'the question',
      from_name: 'Pat',
      from_email: 'pat@example.com',
      recipients: [],
    },
  })

it('reads a row off the message before a discarded reply draft', () => {
  holdDraft('reply')
  const row = withoutHeldDrafts(inboxRow())
  expect(row.draft).toBe(0)
  expect(row.preview).toBe('the question')
  expect(row.from_email).toBe('pat@example.com')
  expect(row.message_count).toBe(1)
  expect(row.draft_ids).toEqual([])
})

it('leaves a row alone while nothing in it is being discarded', () => {
  const row = inboxRow()
  expect(withoutHeldDrafts(row)).toBe(row)
})
