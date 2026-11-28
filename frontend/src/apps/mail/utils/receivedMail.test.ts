import { expect, it } from 'vitest'

import {
  archivable,
  holdsReceivedMail,
  isReceived,
  receivedFolders,
  searchFolders,
  unarchivable,
} from './receivedMail'

const in_ = (...ids: string[]) => ids.map((mailbox_id) => ({ mailbox_id }))

it('tells mail you received from your sent mail and your drafts', () => {
  expect(isReceived({ mailboxes: in_('inbox', 'projects') }, 'sent')).toBe(true)
  expect(isReceived({ mailboxes: in_('sent', 'projects') }, 'sent')).toBe(false)
  expect(isReceived({ draft: 1, mailboxes: in_('drafts') }, 'sent')).toBe(false)
})

it('finds nothing to archive in a conversation of only your own mail', () => {
  const outreach = [{ mailboxes: in_('sent') }, { draft: 1, mailboxes: in_('drafts') }]
  expect(holdsReceivedMail(outreach, 'sent')).toBe(false)
  expect(holdsReceivedMail([...outreach, { mailboxes: in_('inbox') }], 'sent')).toBe(true)
})

it('stops offering Archive once the received mail is archived, whatever your reply says', () => {
  const boxes = { sent: 'sent', archive: 'archive', inbox: 'inbox' }
  const reply = { mailboxes: in_('sent') }
  expect(archivable([{ mailboxes: in_('inbox') }, reply], boxes)).toBe(true)
  expect(archivable([{ mailboxes: in_('archive', 'projects') }, reply], boxes)).toBe(false)
  expect(archivable([reply], boxes)).toBe(false)
  // A reply an earlier move filed in the Inbox: Archive still has it to clear.
  expect(archivable([{ mailboxes: in_('sent', 'inbox') }], boxes)).toBe(true)
})

it('offers Unarchive exactly where Archive has nothing left to do', () => {
  const boxes = { sent: 'sent', archive: 'archive', inbox: 'inbox' }
  const reply = { mailboxes: in_('sent') }
  expect(unarchivable([{ mailboxes: in_('archive', 'projects') }, reply], boxes)).toBe(true)
  expect(unarchivable([{ mailboxes: in_('inbox') }, reply], boxes)).toBe(false)
  expect(unarchivable([{ mailboxes: in_('projects') }, reply], boxes)).toBe(false)
  expect(unarchivable([reply], boxes)).toBe(false)
  // Your own mail that an earlier Archive filed away, with nothing received beside it.
  expect(unarchivable([{ mailboxes: in_('sent', 'archive') }], boxes)).toBe(true)
})

// Where the mail is filed the server works out (see described_folders in row_summary.py): the
// received mail's folders, or your own outreach's where nothing was received.
const row = (holds_received: 0 | 1, ...folders: string[]) => ({
  holds_received,
  filed_in: in_(...folders),
})

it("names where a conversation's received mail is filed, apart from the usual places", () => {
  const boxes = { sent: 'sent', inbox: 'inbox', drafts: 'drafts' }
  const ids = (folders: { mailbox_id: string }[]) => folders.map((f) => f.mailbox_id)
  expect(ids(receivedFolders(row(1, 'inbox', 'projects', 'archive'), boxes, 'sent'))).toEqual([
    'projects',
    'archive',
  ])
  expect(receivedFolders(row(1, 'inbox'), boxes, 'sent')).toEqual([])
  // Nor the list being shown.
  expect(ids(receivedFolders(row(1, 'projects', 'archive'), boxes, 'archive'))).toEqual([
    'projects',
  ])
})

it('says where a found conversation is, the Inbox included', () => {
  const boxes = { sent: 'sent', drafts: 'drafts' }
  expect(searchFolders(row(1, 'inbox', 'projects'), boxes).map((f) => f.mailbox_id)).toEqual([
    'inbox',
    'projects',
  ])
})

it('answers Sent for a found conversation of only your own mail', () => {
  const boxes = { sent: 'sent', drafts: 'drafts' }
  expect(searchFolders(row(0, 'sent'), boxes).map((f) => f.mailbox_id)).toEqual(['sent'])
})
