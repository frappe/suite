import type { DropdownGroupOption } from 'frappe-ui'
import { h } from 'vue'

import { rolesFor, type PrincipalKind } from '@/apps/drive/client/grants'
import { translate as __ } from '@/platform/translation'

export function roleMenu(
  kind: PrincipalKind,
  nodeKind: string,
  current: number | null,
  choose: (role: number) => unknown,
): DropdownGroupOption {
  return {
    group: 'Role',
    hideLabel: true,
    options: rolesFor(kind, nodeKind).map((role) => {
      const isCurrent = role.value === current
      return {
        label: __(role.label),
        icon: isCurrent ? 'lucide-check' : null,
        slots: isCurrent
          ? { suffix: () => h('span', { class: 'sr-only' }, __('Selected')) }
          : undefined,
        onClick: () => void (isCurrent || choose(role.value)),
      }
    }),
  }
}
