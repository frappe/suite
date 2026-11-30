import {
  useKeyboardShortcut,
  type DropdownActionOption,
  type DropdownItem,
  type KeyboardShortcutCombo,
  type KeyboardShortcutConfig,
} from 'frappe-ui'
import { getCurrentInstance } from 'vue'

import {
  isMacPlatform,
  useKeySequences,
  type KeySequenceShortcut,
  type Letter,
} from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'
import { useWorkspace } from '@/platform/workspace'

import { locationLabel } from '../../internal/locations'

export type ListingCommand = Pick<DropdownActionOption, 'onClick' | 'disabled'>

export interface ListingCommands {
  selectAll?: ListingCommand
  clearSelection?: ListingCommand
  move?: ListingCommand
  remove?: ListingCommand
  openInNewTab?: ListingCommand
  share?: ListingCommand
  upload?: ListingCommand
  newFolder?: ListingCommand
  rename?: ListingCommand
  parent?: ListingCommand
  undo?: () => boolean
}

export interface ListingPlace {
  inTrash: () => boolean
}

export type ListingView = 'personal' | 'organization' | 'shared' | 'recent' | 'starred'

export interface ListingViews {
  enabled: () => boolean
  open: (view: ListingView) => unknown
}

export type MenuKey =
  | 'select-all'
  | 'move'
  | 'trash'
  | 'delete-forever'
  | 'restore'
  | 'open'
  | 'open-in-new-tab'
  | 'share'
  | 'rename'
  | 'select'
  | 'remove-from-recent'
  | 'create-folder'
  | 'upload-files'
  | 'upload-folder'

export function menuCommand(
  items: readonly DropdownItem[],
  key: MenuKey,
): ListingCommand | undefined {
  const options = items.flatMap((item) => ('group' in item ? item.options : [item]))
  return options.find(
    (option): option is DropdownActionOption => 'label' in option && option.key === key,
  )
}

type Choose = (offered: ListingCommands) => ListingCommand | undefined

export function useListingShortcuts(
  commands: () => ListingCommands,
  views: ListingViews,
  place: ListingPlace = { inTrash: () => false },
): void {
  const instance = getCurrentInstance()
  async function run(command: ListingCommand, event: KeyboardEvent) {
    try {
      await command.onClick?.(event)
    } catch (error) {
      const report = instance?.appContext.config.errorHandler
      if (report) report(error, instance?.proxy ?? null, 'keyboard shortcut')
      else console.error(error)
    }
  }
  const handle = (pick: Choose) => (event: KeyboardEvent) => {
    const chosen = pick(commands())
    if (!chosen || chosen.disabled) return
    event.preventDefault()
    void run(chosen, event)
  }
  const command = (
    combo: KeyboardShortcutCombo,
    description: string,
    pick: Choose,
    { enabled, guarded = false }: { enabled?: () => boolean; guarded?: boolean } = {},
  ): KeyboardShortcutConfig => {
    const config: KeyboardShortcutConfig = {
      combo,
      description,
      group: __('Files'),
      preventDefault: false,
      handler: (event) => {
        if (guarded && isStray(event)) return
        handle(pick)(event)
      },
    }
    if (enabled) config.enabled = enabled
    return config
  }
  const letter = (key: Letter, description: string, pick: Choose): KeySequenceShortcut => ({
    keys: [key],
    description,
    group: __('Files'),
    handler: handle(pick),
  })
  const view = (key: Letter, description: string, target: ListingView): KeySequenceShortcut => ({
    keys: ['G', key],
    description,
    group: __('Go to'),
    enabled: views.enabled,
    handler: () => void views.open(target),
  })
  const removeKeys = (description: string, enabled: () => boolean) =>
    (['Mod+Backspace', 'Delete'] as const).map((combo) =>
      command(combo, description, (offered) => offered.remove, { enabled, guarded: true }),
    )
  useKeyboardShortcut([
    command('Mod+A', __('Select all'), (offered) => offered.selectAll),
    command('Escape', __('Clear selection'), (offered) => offered.clearSelection),
    command('Ctrl+M', __('Move selected items'), (offered) => offered.move),
    ...removeKeys(__('Move selected items to Trash'), () => !place.inTrash()),
    ...removeKeys(__('Delete selected items forever'), () => place.inTrash()),
    command('F2', __('Rename'), (offered) => offered.rename, { guarded: true }),
    command(
      isMacPlatform() ? 'Mod+ArrowUp' : 'Alt+ArrowUp',
      __('Open parent folder'),
      (offered) => offered.parent,
      { guarded: true },
    ),
    {
      combo: 'Mod+Z',
      description: __('Undo'),
      group: __('Files'),
      preventDefault: false,
      handler: (event) => {
        if (!isStray(event) && commands().undo?.()) event.preventDefault()
      },
    },
    command('Mod+Enter', __('Open selected item in a new tab'), (offered) => offered.openInNewTab),
  ])
  useKeySequences([
    letter('S', __('Share selected item'), (offered) => offered.share),
    letter('U', __('Upload files'), (offered) => offered.upload),
    letter('N', __('New folder'), (offered) => offered.newFolder),
    view('H', __('My files'), 'personal'),
    view(
      'E',
      useWorkspace().workspaceName.value ? locationLabel('organization') : __('Organization files'),
      'organization',
    ),
    view('I', __('Shared with me'), 'shared'),
    view('R', __('Recent'), 'recent'),
    view('F', __('Starred'), 'starred'),
  ])
}

function isStray(event: KeyboardEvent): boolean {
  const target = event.target
  return (
    event.repeat ||
    (target instanceof Element && !!target.closest('[role="menu"], [role="listbox"]'))
  )
}
