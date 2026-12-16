import type { Component } from 'vue'

import type { Thread } from '@/apps/mail/types'
import { onlyDrafts } from '@/apps/mail/utils/threadSummary'
import type { timeMenuOptions } from '@/apps/mail/utils/timeMenuOptions'

type TimeMenuOptions = ReturnType<typeof timeMenuOptions>

export interface SelectAction {
  group: 'act' | 'later' | 'selection'
  label: string
  shortLabel: string
  onClick: () => void
  icon: string
  condition: () => boolean
  menu?: Component
  submenu?: () => TimeMenuOptions
  spare?: boolean
}

export interface FilingMenu {
  label: string
  icon: string
  options: { label: string; icon?: string | Component; onClick?: () => void }[]
}

export interface SelectHandlers {
  star: () => void
  unstar: () => void
  archive: () => void
  unarchive?: () => void
  junk: () => void
  notJunk: () => void
  trash: () => void
  delete: () => void
  read: () => void
  unread: () => void
  pin: () => void
  unpin: () => void
  snooze: () => void
  snoozeMenu?: Component
  snoozeOptions?: () => TimeMenuOptions
  unsnooze: () => void
}

export const selectActions = (
  selected: () => Thread[],
  folder: () => {
    archive: boolean
    trash: boolean
    drafts: boolean
    pinnable?: boolean
    snoozable?: boolean
    snoozed?: boolean
    sent?: string
    archiveId?: string
    inboxId?: string
  },
  run: SelectHandlers,
): SelectAction[] => {
  const some = (test: (thread: Thread) => boolean) => () => selected().some(test)
  const notDrafts = (test: (thread: Thread) => boolean) => () => !folder().drafts && some(test)()
  const boxesOf = (thread: Thread) => ({
    sent: thread.sent ?? folder().sent,
    archive: thread.archive ?? folder().archiveId,
    inbox: thread.inbox ?? folder().inboxId,
  })
  return [
    {
      group: 'act',
      label: __('Mark as Read (Shift+U)'),
      shortLabel: __('Read'),
      onClick: run.read,
      icon: 'lucide-mail-open',
      condition: notDrafts((t) => t.seen === 0),
    },
    {
      group: 'act',
      label: __('Mark as Unread (U)'),
      shortLabel: __('Unread'),
      onClick: run.unread,
      icon: 'lucide-mail',
      condition: notDrafts((t) => t.seen === 1),
    },
    {
      group: 'act',
      label: __('Archive (E)'),
      shortLabel: __('Archive'),
      onClick: run.archive,
      icon: 'lucide-archive',
      condition: () =>
        !folder().archive &&
        notDrafts((t) => (boxesOf(t).archive ? !!t.can_archive : !!t.holds_received))(),
    },
    {
      group: 'act',
      label: __('Unarchive'),
      shortLabel: __('Unarchive'),
      onClick: () => run.unarchive?.(),
      icon: 'lucide-archive-restore',
      spare: true,
      condition: () =>
        !!run.unarchive && notDrafts((t) => !!boxesOf(t).archive && !!t.can_unarchive)(),
    },
    {
      group: 'act',
      label: __('Mark as Junk (!)'),
      shortLabel: __('Junk'),
      onClick: run.junk,
      icon: 'lucide-circle-alert',
      condition: notDrafts((t) => t.junk === 0 && !!t.holds_received),
    },
    {
      group: 'act',
      label: __('Mark as Not Junk'),
      shortLabel: __('Not Junk'),
      onClick: run.notJunk,
      icon: 'lucide-circle-check',
      spare: true,
      condition: some((t) => t.junk === 1),
    },
    {
      group: 'act',
      label: __('Move to Trash (Delete)'),
      shortLabel: __('Trash'),
      onClick: run.trash,
      icon: 'lucide-trash-2',
      condition: () => !folder().trash && !folder().drafts,
    },
    {
      group: 'act',
      label: __('Discard (Delete)'),
      shortLabel: __('Discard'),
      onClick: run.delete,
      icon: 'lucide-trash-2',
      condition: () => folder().drafts,
    },
    {
      group: 'act',
      label: __('Delete Conversations (Shift+Delete)'),
      shortLabel: __('Delete'),
      onClick: run.delete,
      icon: 'lucide-trash-2',
      condition: () => folder().trash,
    },
    {
      group: 'later',
      get label() {
        return folder().snoozed ? __('Change snooze time') : __('Snooze')
      },
      shortLabel: __('Snooze'),
      onClick: run.snooze,
      menu: run.snoozeMenu,
      submenu: run.snoozeOptions,
      icon: 'lucide-clock',
      condition: () => !!(folder().snoozable || folder().snoozed) && some(() => true)(),
    },
    {
      group: 'later',
      label: __('Unsnooze'),
      shortLabel: __('Unsnooze'),
      onClick: run.unsnooze,
      icon: 'lucide-alarm-clock-off',
      condition: () => !!folder().snoozed && some(() => true)(),
    },
    {
      group: 'later',
      label: __('Pin to Top'),
      shortLabel: __('Pin'),
      onClick: run.pin,
      icon: 'lucide-pin',
      condition: () => !!folder().pinnable && some((t) => !t.pinned)(),
    },
    {
      group: 'later',
      label: __('Unpin'),
      shortLabel: __('Unpin'),
      onClick: run.unpin,
      icon: 'lucide-pin-off',
      condition: () => !!folder().pinnable && some((t) => !!t.pinned)(),
    },
    {
      group: 'selection',
      label: __('Star'),
      shortLabel: __('Star'),
      onClick: run.star,
      icon: 'lucide-star',
      condition: notDrafts((t) => t.flagged === 0 && !onlyDrafts(t)),
    },
    {
      group: 'selection',
      label: __('Unstar'),
      shortLabel: __('Unstar'),
      onClick: run.unstar,
      icon: 'lucide-star-off',
      condition: notDrafts((t) => t.flagged === 1),
    },
  ]
}

export const foldedToolbar = (actions: SelectAction[], filing: FilingMenu[]) => {
  const shown = actions.filter((action) => action.condition())
  const inGroup = (group: SelectAction['group']) => shown.filter((action) => action.group === group)
  const menu: (SelectAction | FilingMenu)[][] = [
    filing,
    [...inGroup('later'), ...inGroup('selection')],
  ]
  return { buttons: inGroup('act'), menu: menu.filter((group) => group.length) }
}

export const PHONE_BAR_BUTTONS = 6

export const phoneBar = (acts: SelectAction[], withMore: boolean) => {
  if (acts.length + (withMore ? 1 : 0) <= PHONE_BAR_BUTTONS) return { buttons: acts, folded: [] }
  const over = acts.length - (PHONE_BAR_BUTTONS - 1)
  const last = [...acts].reverse()
  const folding = new Set([...new Set([...last.filter((a) => a.spare), ...last])].slice(0, over))
  return {
    buttons: acts.filter((a) => !folding.has(a)),
    folded: acts.filter((a) => folding.has(a)),
  }
}
