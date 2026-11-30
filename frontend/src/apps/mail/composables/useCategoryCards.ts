import { computed } from 'vue'

import type { InboxCategory, InboxTab } from '@/apps/mail/composables/useInboxTabs'
import { userStore } from '@/apps/mail/stores/user'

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
  const counts = computed(() => {
    const scope = where()
    if (!scope) return undefined
    return scope === 'unified' ? store.unifiedTabCounts : store.tabCounts
  })

  const ready = computed(() => !!counts.value && counts.value.status !== 'pending')

  const cards = computed<CategoryCard[]>(() =>
    tabs()
      .filter((tab) => OTHERS.some((category) => category === tab.id))
      .map((tab) =>
        cardFor(tab, counts.value?.data?.find((count) => count.category === tab.id)?.newest ?? []),
      )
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
