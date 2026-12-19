import { h } from 'vue'

import { translate as __ } from '@/platform/translation'

import AccountMark from './AccountMark.vue'

export interface Account {
  id: string
  _name: string | null
  is_personal?: boolean | 0 | 1
}

export interface AllAccountsOption {
  label: string
  active: boolean
  onSelect: () => void
  unread?: number
}

export type AccountUnread = Readonly<Record<string, number>>

export const accountUnreadLabel = (count: number) => (count > 99 ? '99+' : String(count))

export const accountSubmenu = (
  accounts: Account[] | undefined,
  activeId: string | undefined,
  onSelect: (id: string) => void,
  all?: AllAccountsOption,
  unread: AccountUnread = {},
) => {
  const end =
    (active: boolean, count = 0) =>
    () => {
      if (active) {
        return h('span', {
          class: 'lucide-check icon size-4 shrink-0 text-ink-gray-7',
          'aria-hidden': 'true',
        })
      }
      if (count <= 0) return null
      return h('span', { class: 'text-sm tabular-nums text-ink-gray-5' }, [
        accountUnreadLabel(count),
        h('span', { class: 'sr-only' }, ` ${__('unread')}`),
      ])
    }

  const ordered = [...(accounts ?? [])].sort(
    (a, b) => Number(!!b.is_personal) - Number(!!a.is_personal),
  )

  const rows = ordered.map((account) => ({
    label: account._name ?? account.id,
    onClick: () => onSelect(account.id),
    slots: {
      prefix: () => h(AccountMark, { name: account._name ?? account.id }),
      suffix: end(!all?.active && account.id === activeId, unread[account.id]),
    },
  }))

  if (!all || rows.length < 2) return rows

  return [
    ...rows,
    {
      label: all.label,
      onClick: all.onSelect,
      slots: {
        prefix: () => h(AccountMark, { name: null }),
        suffix: end(all.active, all.unread),
      },
    },
  ]
}
