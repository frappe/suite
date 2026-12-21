import { translate as __ } from '@/platform/translation'

import type { Notice, NoticeKind, SessionStatus, Trouble } from './types'

const NOTICES: Record<NoticeKind, () => string> = {
  changed: () => __('Someone else just changed this, so not all of your change was added'),
  'cant-undo': () => __("This can't be undone any more"),
  gone: () => __("Someone deleted the cells you changed, so your change wasn't added"),
  deleted: () => __('Someone deleted text you just typed before they had seen it'),
  covered: () => __('Text you just typed is hidden under a merged cell'),
  check: () => __('Your last change was added while you were away. Check that it looks right.'),
  'sort-merged': () => __("Rows with merged cells can't be sorted"),
  'grid-full': () => __('There is no room for more rows or columns'),
  'too-large': () => __('This change is too large. Make it in smaller parts.'),
  'name-taken': () => __('There is already a sheet with this name'),
  renamed: () => __("Someone else just renamed this sheet, so your name wasn't used"),
  'last-tab': () => __("You can't delete the last sheet"),
  'last-line': () => __("You can't delete every row or column of a sheet"),
  'no-version': () => __("This version can't be restored"),
  'too-old': () => __("Changes you made a while ago can't be added any more"),
  refused: () => __("Your change couldn't be added"),
  'needs-internet': () => __('You need to be online to do this'),
  'read-only': () => __("You can't edit this spreadsheet"),
}

export function noticeText({
  kind,
  actions = [],
}: Pick<Notice, 'kind'> & Partial<Pick<Notice, 'actions'>>): string {
  if (kind === 'changed' && actions.length > 1)
    return __("{0} of your changes weren't added because someone else changed those cells", [
      actions.length,
    ])
  return NOTICES[kind]()
}

const TROUBLES: Record<Trouble, () => string> = {
  offline: () => __("You're offline. Your changes are sent when you're back online."),
  'signed-out': () => __("You're signed out. Sign in to save your changes."),
  'stale-session': () => __('You signed in again in another tab. Reload to keep saving.'),
  locked: () => __('This spreadsheet was locked. Unlock it to save your changes.'),
  'other-user': () => __('Someone else is now signed in here. Reload to continue.'),
  'lost-edit': () => __('You can no longer edit this spreadsheet.'),
  'lost-read': () => __('You can no longer open this spreadsheet.'),
  'too-many-cells': () =>
    __('This spreadsheet has more than 1 million filled cells, so it is view-only.'),
  'new-version': () => __('There is a newer version of Sheets. Reload to keep editing.'),
  moved: () => __('Sheets was updated for this spreadsheet. Reload to keep editing.'),
}

export const NEEDS_RELOAD: ReadonlySet<Trouble> = new Set<Trouble>([
  'stale-session',
  'other-user',
  'new-version',
  'moved',
])

export function troubleText(
  trouble: Trouble,
  { unsent, isKeptOnDevice }: Pick<SessionStatus, 'unsent' | 'isKeptOnDevice'>,
): string {
  const text = TROUBLES[trouble]()
  if (!unsent || isKeptOnDevice) return text
  const advice = NEEDS_RELOAD.has(trouble)
    ? __('Copy your latest changes before you reload.')
    : __('Keep this tab open.')
  return `${text} ${advice}`
}
