import { describe, expect, it } from 'vitest'

import { mailSearchEmptyState } from './composables'

const search = (over: Partial<Parameters<typeof mailSearchEmptyState>[0]>) =>
  mailSearchEmptyState({
    text: 'zebra',
    filtered: false,
    removeFilters: () => {},
    searchAllAccounts: () => {},
    ...over,
  })
const labels = (state: ReturnType<typeof mailSearchEmptyState>) =>
  state.waysOut.map((way) => way.label)

describe('mailSearchEmptyState', () => {
  it('says what was searched', () => {
    expect(search({}).title).toBe('No mail matches “zebra”')
    expect(search({ filtered: true }).title).toBe('No mail matches “zebra” with these filters')
    expect(search({ text: '', filtered: true }).title).toBe('No mail matches these filters')
    expect(search({ account: 'ada@example.com' }).description).toBe(
      'Searched only ada@example.com.',
    )
  })

  it('offers only the ways out that could change the answer', () => {
    expect(labels(search({}))).toEqual([])
    expect(labels(search({ filtered: true }))).toEqual(['Remove filters'])
    expect(labels(search({ account: 'ada@example.com' }))).toEqual(['Search all accounts'])
  })
})
