import { computed } from 'vue'

import { api, useQuery } from '@/api'
import type { InboxCategory, InboxTab } from '@/apps/mail/composables/useInboxTabs'
import { userStore } from '@/apps/mail/stores/user'

const READ = 20
const OTHERS: InboxCategory[] = ['updates', 'forums', 'promotions', 'social']

export interface CategoryCard {
  tab: InboxTab
  latest?: string
  senders: string[]
}

interface CardRow {
  received_at: string
  from_name?: string | null
  from_email: string
}

export const cardFor = (tab: InboxTab, rows: CardRow[]): CategoryCard => {
  const newestFirst = [...rows].sort(
    (a, b) => Date.parse(b.received_at) - Date.parse(a.received_at),
  )
  const senders = new Set(newestFirst.map((row) => row.from_name || row.from_email.split('@')[0]))
  return { tab, latest: newestFirst[0]?.received_at, senders: [...senders] }
}

export const useCategoryCards = (
  where: () => 'account' | 'unified' | false,
  tabs: () => InboxTab[],
) => {
  const store = userStore()
  const shown = (category: InboxCategory) => !!where() && tabs().some((tab) => tab.id === category)

  const queries = OTHERS.map((category) => ({
    category,
    account: useQuery(api.mail.threads.list, () =>
      shown(category) && where() === 'account'
        ? {
            account: store.accountId,
            mailbox: store.mailboxIds.inbox,
            limit: READ,
            start: 0,
            category,
          }
        : false,
    ),
    unified: useQuery(api.mail.unified.threads, () =>
      shown(category) && where() === 'unified'
        ? { folder: 'inbox', limit: READ, start: 0, category }
        : false,
    ),
  }))

  const ready = computed(
    () =>
      !!where() &&
      queries.every(({ category, account, unified }) =>
        shown(category) ? (where() === 'unified' ? unified : account).status !== 'pending' : true,
      ),
  )

  const cards = computed<CategoryCard[]>(() =>
    queries
      .flatMap(({ category, account, unified }) => {
        const tab = tabs().find((t) => t.id === category)
        if (!tab || !where()) return []
        return [
          cardFor(tab, (where() === 'unified' ? unified.data?.rows : account.data?.rows) ?? []),
        ]
      })
      .sort((a, b) => newest(b) - newest(a)),
  )

  return { cards, ready }
}

const newest = (card: CategoryCard) => (card.latest ? Date.parse(card.latest) : -Infinity)

export const byLatestMail = (tabs: InboxTab[], cards: CategoryCard[]): InboxTab[] => {
  const rank = (tab: InboxTab) => {
    if (tab.id === 'primary') return -1
    if (tab.id === 'all') return cards.length + 1
    const at = cards.findIndex((card) => card.tab.id === tab.id)
    return at < 0 ? cards.length : at
  }
  return [...tabs].sort((a, b) => rank(a) - rank(b))
}
