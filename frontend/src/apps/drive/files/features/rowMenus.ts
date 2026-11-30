import type { DropdownGroupOption, DropdownItem, DropdownOption } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import type { MenuKey } from './shortcuts/useListingShortcuts'

const NOT_FOR_OPEN_FOLDER: readonly MenuKey[] = [
  'open',
  'open-in-new-tab',
  'select',
  'remove-from-recent',
  'restore',
  'delete-forever',
]
const NOT_FOR_SELECTION: readonly MenuKey[] = ['select', 'remove-from-recent']

export function folderMenu(rowMenu: readonly DropdownItem[], trash: () => unknown): DropdownItem[] {
  const groups = withoutKeys(rowMenu, NOT_FOR_OPEN_FOLDER).map((item): DropdownItem => {
    if (!isGroup(item)) return item
    const options = item.options.map((option): DropdownOption =>
      option.key === 'trash' && !option.submenu && !option.switch
        ? { ...option, onClick: trash }
        : option,
    )
    return { ...item, options }
  })
  const [first, ...rest] = groups
  if (!first || !isGroup(first)) return groups
  return [{ ...first, group: __('This folder'), hideLabel: false }, ...rest]
}

export function selectionMenu(rowMenu: readonly DropdownItem[]): DropdownItem[] {
  return withoutKeys(rowMenu, NOT_FOR_SELECTION)
}

function withoutKeys(items: readonly DropdownItem[], keys: readonly MenuKey[]): DropdownItem[] {
  const kept = (option: DropdownOption) => !keys.includes(option.key)
  return items.flatMap((item): DropdownItem[] => {
    if (!isGroup(item)) return kept(item) ? [item] : []
    const options = item.options.filter(kept)
    return options.length ? [{ ...item, options }] : []
  })
}

function isGroup(item: DropdownItem): item is DropdownGroupOption {
  return 'group' in item && Array.isArray(item.options)
}
