import { expect, it } from 'vitest'

import { api } from './generated'

it('accepts a Snoozed folder in the mailbox list', async () => {
  const { validateOutput } = await api.mailboxes.list.loadValidators!()
  const snoozed = {
    name: 'h|l',
    id: 'l',
    _name: 'Snoozed',
    role: 'snoozed',
    total_emails: 1,
    total_threads: 1,
    unread_threads: 1,
    subscribed: true,
    slug: 'snoozed',
  }
  expect(() => validateOutput([snoozed])).not.toThrow()
})
