import { Avatar, KeyboardShortcut, type DropdownOption, type DropdownOptions } from 'frappe-ui'
import { computed, h, type ComputedRef } from 'vue'

import { api, useQuery } from '@/api'
import type { AccountSheetArea, AreaDefinition } from '@/platform/contracts'
import { useSession } from '@/platform/session'
import { openAreaShortcuts } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'
import { setUpTwoFactor, useTwoFactorDeadline } from '@/shell/twoFactorDeadline'

export function accountSheetAreas(areas: readonly AreaDefinition[]): AccountSheetArea[] {
  return areas.filter((area): area is AccountSheetArea => area.phonePlacement === 'account')
}

export function useAccountMenu(
  area: () => string | undefined = () => undefined,
): ComputedRef<DropdownOptions> {
  const session = useSession()
  const { due } = useTwoFactorDeadline()
  const signedIn = useQuery(api.suite.signedInAccounts.list, () =>
    session.capabilities.value.multipleAccounts ? {} : false,
  )

  async function switchTo(n: number) {
    await session.switchAccount(n)
    window.location.replace(area() ?? '/home')
  }

  async function addAccount() {
    await session.beginAddAccount()
    window.location.replace(`/login?redirect-to=${encodeURIComponent(area() ?? '/home')}`)
  }

  function accountGroups(): DropdownOptions {
    if (!session.capabilities.value.multipleAccounts) return []
    const others = (signedIn.data ?? []).filter(
      (account): account is typeof account & { n: number } => account.n !== null,
    )
    const options: DropdownOption[] = [
      ...others.map((account) => ({
        label: account.full_name,
        description: account.email,
        onClick: () => switchTo(account.n),
        slots: {
          prefix: () =>
            h(Avatar, {
              size: 'sm',
              label: account.full_name,
              image: account.user_image ?? undefined,
            }),
        },
      })),
      { label: __('Add account'), icon: 'lucide-user-plus', onClick: addAccount },
    ]
    return [{ group: __('Accounts'), hideLabel: true, options }]
  }

  return computed<DropdownOptions>(() => {
    const user = session.user.value
    const name = user?.fullName || user?.id || __('Account')
    const email = user?.email ?? ''

    return [
      {
        group: __('Account'),
        hideLabel: true,
        options: [
          {
            label: name,
            disabled: true,
            slots: {
              item: () =>
                h('div', { class: 'flex min-w-0 flex-col px-2 py-1.5' }, [
                  h('span', { class: 'truncate text-base font-medium text-ink-gray-8' }, name),
                  email && email !== name
                    ? h('span', { class: 'truncate text-sm text-ink-gray-5' }, email)
                    : null,
                ]),
            },
          },
        ],
      },
      ...accountGroups(),
      {
        group: __('Go to'),
        hideLabel: true,
        options: [
          {
            label: __('Set up 2FA'),
            icon: 'lucide-shield-alert',
            condition: () => due.value !== null,
            onClick: setUpTwoFactor,
          },
          {
            label: __('Keyboard shortcuts'),
            icon: 'lucide-keyboard',
            onClick: () => openAreaShortcuts(),
            slots: { suffix: () => h(KeyboardShortcut, { combo: '?', class: 'leading-none' }) },
          },
        ],
      },
      {
        group: __('Session'),
        hideLabel: true,
        options: [
          {
            label: __('Log out'),
            icon: 'lucide-log-out',
            onClick: () => void session.logout().then(() => window.location.reload()),
          },
        ],
      },
    ]
  })
}
