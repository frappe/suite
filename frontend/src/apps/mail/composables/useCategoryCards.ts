import { computed } from 'vue'

import type { InboxCategory, InboxTab } from '@/apps/mail/composables/useInboxTabs'
import { userStore } from '@/apps/mail/stores/user'

const OTHERS: InboxCategory[] = ['updates', 'forums', 'promotions', 'social']

/** A category other than Primary, as a phone's card names it. */
export interface CategoryCard {
  tab: InboxTab
  /** When its newest mail came. */
  latest?: string
  /** Who its newest mail is from, newest first, each once. */
  senders: string[]
}

/** A thread as a card reads it. */
interface CardRow {
  received_at: string
  from_name?: string | null
  from_email: string
}

/** A category's card from its threads, in whatever order the list keeps them: newest first. */
export const cardFor = (tab: InboxTab, rows: CardRow[]): CategoryCard => {
  const newestFirst = [...rows].sort(
    (a, b) => Date.parse(b.received_at) - Date.parse(a.received_at),
  )
  const senders = new Set(newestFirst.map((row) => row.from_name || row.from_email.split('@')[0]))
  return { tab, latest: newestFirst[0]?.received_at, senders: [...senders] }
}

/**
 * The categories other than Primary that have a tab, each with its newest mail, the category with
 * the newest mail first: an account's Inbox (`'account'`), or every account's at once
 * (`'unified'`), or none (`false`). A phone draws them as cards over Primary (CategoryCards),
 * naming who wrote; a desktop only orders its tabs by them (`byLatestMail`). Each tab's count
 * carries its newest conversations (`get_tab_counts`), so this reads nothing of its own. `ready`
 * once the counts have answered, their mail or a failure, so the cards land at once, in their
 * order, rather than one by one, and a failure leaves the cards bare rather than the row loading.
 */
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
      .filter((tab) => (OTHERS as string[]).includes(tab.id))
      .map((tab) =>
        cardFor(
          tab,
          counts.value?.data?.find((count) => count.category === tab.id)?.newest ?? [],
        ),
      )
      .sort((a, b) => newest(b) - newest(a)),
  )

  return { cards, ready }
}

const newest = (card: CategoryCard) => (card.latest ? Date.parse(card.latest) : -Infinity)

/**
 * The tabs in the order of `cards` (the newest mail first): Primary still leads and All mail still
 * ends them, and a category not in `cards` (still loading) follows the ones that are.
 */
export const byLatestMail = (tabs: InboxTab[], cards: CategoryCard[]): InboxTab[] => {
  const rank = (tab: InboxTab) => {
    if (tab.id === 'primary') return -1
    if (tab.id === 'all') return cards.length + 1
    const at = cards.findIndex((card) => card.tab.id === tab.id)
    return at < 0 ? cards.length : at
  }
  return [...tabs].sort((a, b) => rank(a) - rank(b))
}
