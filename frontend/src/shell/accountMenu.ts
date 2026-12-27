import { KeyboardShortcut, type DropdownOptions } from 'frappe-ui'
import { computed, h, type ComputedRef } from 'vue'

import type { AccountSheetArea, AreaDefinition } from '@/platform/contracts'
import { useSession } from '@/platform/session'
import { openAreaShortcuts } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'
import { setUpTwoFactor, useTwoFactorDeadline } from '@/shell/twoFactorDeadline'

export function accountSheetAreas(areas: readonly AreaDefinition[]): AccountSheetArea[] {
  return areas.filter((area): area is AccountSheetArea => area.phonePlacement === 'account')
}

export function useAccountMenu(): ComputedRef<DropdownOptions> {
  const session = useSession()
  const { due } = useTwoFactorDeadline()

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
