import { describe, expect, it } from 'vitest'

import { searchesEveryAccountFrom } from './composables'

describe('searchesEveryAccountFrom', () => {
  it('covers every account from All Inboxes, and one account from inside it', () => {
    expect(searchesEveryAccountFrom({ name: 'mail-unified', params: {}, query: {} })).toBe(true)
    expect(searchesEveryAccountFrom({ name: 'mail-unified-mail', params: {}, query: {} })).toBe(
      true,
    )
    expect(
      searchesEveryAccountFrom({ name: 'mail-mailbox', params: { mailbox: 'inbox' }, query: {} }),
    ).toBe(false)
  })

  it('keeps the scope of a search already open', () => {
    const search = (query: Record<string, string>) =>
      searchesEveryAccountFrom({ name: 'mail-mailbox', params: { mailbox: 'search' }, query })
    expect(search({ text: 'invoice', all_accounts: '1' })).toBe(true)
    expect(search({ text: 'invoice' })).toBe(false)
  })
})
