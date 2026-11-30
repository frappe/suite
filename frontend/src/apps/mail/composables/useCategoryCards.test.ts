import { expect, it, vi } from 'vitest'

import type { InboxTab, InboxTabId } from './useInboxTabs'

type Newest = { received_at: string; from_name: string | null; from_email: string }
type Counts = { status: string; data?: { category: string; newest: Newest[] }[] }

const store = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  const pending = (): Counts => ({ status: 'pending' })
  return reactive({ tabCounts: pending(), unifiedTabCounts: pending() })
})
vi.mock('@/apps/mail/stores/user', () => ({ userStore: () => store }))

const { byLatestMail, cardFor, useCategoryCards } = await import('./useCategoryCards')

const tab = (id: InboxTabId): InboxTab => ({ id, label: id, icon: '', unread: 0 })

it('orders the tabs by newest mail, keeping Primary first and All mail last', () => {
  const ids: InboxTabId[] = ['primary', 'updates', 'forums', 'promotions', 'social', 'all']
  const tabs = ids.map(tab)
  // Social's newest mail is the newest; Updates has not loaded yet.
  const cards = [tab('social'), tab('forums'), tab('promotions')].map((t) => ({
    tab: t,
    senders: [],
  }))
  expect(byLatestMail(tabs, cards).map((t) => t.id)).toEqual([
    'primary',
    'social',
    'forums',
    'promotions',
    'updates',
    'all',
  ])
})

it('dates a card by its newest mail, not the pinned mail the Inbox lists first', () => {
  // As the Inbox lists them: a pinned thread from last month, then the rest newest first.
  const card = cardFor(tab('updates'), [
    { received_at: '2026-10-20T09:00:00Z', from_name: 'Old Pin', from_email: 'pin@example.com' },
    { received_at: '2026-11-21T09:00:00Z', from_name: 'Dana', from_email: 'dana@example.com' },
    { received_at: '2026-11-19T09:00:00Z', from_name: '', from_email: 'lee@example.com' },
  ])

  expect(card.latest).toBe('2026-11-21T09:00:00Z')
  expect(card.senders).toEqual(['Dana', 'lee', 'Old Pin'])
})

it("draws the cards from each tab's count, the category with the newest mail first", () => {
  const mail = (at: string, name: string): Newest => ({
    received_at: at,
    from_name: name,
    from_email: `${name.toLowerCase()}@example.com`,
  })
  const ids: InboxTabId[] = ['primary', 'updates', 'forums', 'social']
  const tabs = ids.map(tab)
  const { cards, ready } = useCategoryCards(
    () => 'account',
    () => tabs,
  )
  expect(ready.value).toBe(false)

  store.tabCounts = {
    status: 'success',
    data: [
      { category: 'primary', newest: [] },
      { category: 'updates', newest: [mail('2026-11-20T09:00:00Z', 'Dana')] },
      {
        category: 'forums',
        newest: [mail('2026-11-22T09:00:00Z', 'Lee'), mail('2026-11-21T09:00:00Z', 'Ash')],
      },
      { category: 'social', newest: [] },
    ],
  }

  // Primary has no card; Forums has the newest mail; Social, with none, comes last.
  expect(ready.value).toBe(true)
  expect(cards.value.map((card) => [card.tab.id, card.senders])).toEqual([
    ['forums', ['Lee', 'Ash']],
    ['updates', ['Dana']],
    ['social', []],
  ])
})
