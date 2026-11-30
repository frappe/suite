import {
  AlarmClockOff,
  Archive,
  ArchiveRestore,
  CircleAlert,
  CircleCheck,
  Clock,
  Mail as MailIcon,
  MailOpen,
  Pin,
  PinOff,
  Star,
  StarOff,
  Trash2,
} from 'lucide-vue-next'
import type { Component } from 'vue'

import type { Thread } from '@/apps/mail/types'
import { archivable, holdsReceivedMail, unarchivable } from '@/apps/mail/utils/receivedMail'
import type { timeMenuOptions } from '@/apps/mail/utils/timeMenuOptions'

type TimeMenuOptions = ReturnType<typeof timeMenuOptions>

export interface SelectAction {
  group: 'act' | 'later' | 'selection'
  label: string
  shortLabel: string
  onClick: () => void
  icon: typeof Star
  condition: () => boolean
  menu?: Component
  submenu?: () => TimeMenuOptions
  spare?: boolean
}

export interface FilingMenu {
  label: string
  icon: Component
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
  const messagesOf = (thread: Thread) => (thread.messages?.length ? thread.messages : [thread])
  const received = (thread: Thread) => holdsReceivedMail(messagesOf(thread), boxesOf(thread).sent)
  return [
    {
      group: 'act',
      label: __('Mark as Read (Shift+U)'),
      shortLabel: __('Read'),
      onClick: run.read,
      icon: MailOpen,
      condition: notDrafts((t) => t.seen === 0),
    },
    {
      group: 'act',
      label: __('Mark as Unread (U)'),
      shortLabel: __('Unread'),
      onClick: run.unread,
      icon: MailIcon,
      condition: notDrafts((t) => t.seen === 1),
    },
    {
      group: 'act',
      label: __('Archive (E)'),
      shortLabel: __('Archive'),
      onClick: run.archive,
      icon: Archive,
      condition: () =>
        !folder().archive &&
        notDrafts((t) =>
          boxesOf(t).archive ? archivable(messagesOf(t), boxesOf(t)) : received(t),
        )(),
    },
    {
      group: 'act',
      label: __('Unarchive'),
      shortLabel: __('Unarchive'),
      onClick: () => run.unarchive?.(),
      icon: ArchiveRestore,
      spare: true,
      condition: () =>
        !!run.unarchive &&
        notDrafts((t) => !!boxesOf(t).archive && unarchivable(messagesOf(t), boxesOf(t)))(),
    },
    {
      group: 'act',
      label: __('Mark as Junk (!)'),
      shortLabel: __('Junk'),
      onClick: run.junk,
      icon: CircleAlert,
      condition: notDrafts((t) => t.junk === 0 && received(t)),
    },
    {
      group: 'act',
      label: __('Mark as Not Junk'),
      shortLabel: __('Not Junk'),
      onClick: run.notJunk,
      icon: CircleCheck,
      spare: true,
      condition: some((t) => t.junk === 1),
    },
    {
      group: 'act',
      label: __('Move to Trash (Delete)'),
      shortLabel: __('Trash'),
      onClick: run.trash,
      icon: Trash2,
      condition: () => !folder().trash && !folder().drafts,
    },
    {
      group: 'act',
      label: __('Discard (Delete)'),
      shortLabel: __('Discard'),
      onClick: run.delete,
      icon: Trash2,
      condition: () => folder().drafts,
    },
    {
      group: 'act',
      label: __('Delete Conversations (Shift+Delete)'),
      shortLabel: __('Delete'),
      onClick: run.delete,
      icon: Trash2,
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
      icon: Clock,
      condition: () => !!(folder().snoozable || folder().snoozed) && some(() => true)(),
    },
    {
      group: 'later',
      label: __('Unsnooze'),
      shortLabel: __('Unsnooze'),
      onClick: run.unsnooze,
      icon: AlarmClockOff,
      condition: () => !!folder().snoozed && some(() => true)(),
    },
    {
      group: 'later',
      label: __('Pin to Top'),
      shortLabel: __('Pin'),
      onClick: run.pin,
      icon: Pin,
      condition: () => !!folder().pinnable && some((t) => !t.pinned)(),
    },
    {
      group: 'later',
      label: __('Unpin'),
      shortLabel: __('Unpin'),
      onClick: run.unpin,
      icon: PinOff,
      condition: () => !!folder().pinnable && some((t) => !!t.pinned)(),
    },
    {
      group: 'selection',
      label: __('Star'),
      shortLabel: __('Star'),
      onClick: run.star,
      icon: Star,
      condition: notDrafts((t) => t.flagged === 0 && !(t.draft && !t.messages?.length)),
    },
    {
      group: 'selection',
      label: __('Unstar'),
      shortLabel: __('Unstar'),
      onClick: run.unstar,
      icon: StarOff,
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
