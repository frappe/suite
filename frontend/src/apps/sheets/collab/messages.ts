import type { Blocked, RoomStatus } from '@/platform/collab'
import { translate as __ } from '@/platform/translation'

export interface Banner {
  text: string
  link?: { label: string; href: string }
  after?: string
  canReload?: boolean
}

export type SaveState = 'clean' | 'saving' | 'unsaved' | 'failed'

export function saveStateOf(status: RoomStatus): SaveState {
  if (status.saveState === 'failed') return 'failed'
  if (status.saveState === 'saving') return 'saving'
  if (status.saveState === 'unsaved' || status.unsentCount + status.othersUnsentCount > 0)
    return 'unsaved'
  return 'clean'
}

export function hasUnsentWork(status: RoomStatus): boolean {
  return status.unsentCount > 0
}

export function editingStateOf(status: RoomStatus): 'editing' | 'paused' | 'closed' {
  if (status.blockReason === 'lost_edit' || status.blockReason === 'lost_read') return 'closed'
  if (status.saveState === 'failed' || status.blockReason === 'offline') return 'paused'
  if (status.canWrite) return 'editing'
  if (status.blockReason || status.pauseReason || status.holdReason || status.isRestoring)
    return 'paused'
  return 'closed'
}

const STOP_MESSAGES = new Map<string, () => string>([
  ['poison', () => __("This spreadsheet can't hold a change made in this tab, so saving stopped.")],
  ['browser', () => __("This spreadsheet can't be edited in this browser version.")],
  ['too_large', () => __('A change in this tab is too large to save. Make it in smaller parts.')],
  [
    'disabled',
    () => __('Editing together was switched off for Sheets, so saving stopped in this tab.'),
  ],
  [
    'schema',
    () =>
      __(
        'This spreadsheet was edited in a newer version of Sheets, so saving stopped in this tab.',
      ),
  ],
  [
    'restored',
    () =>
      __(
        "A version of this spreadsheet was restored, so changes made in this tab before it weren't saved.",
      ),
  ],
  ['clock_gap', () => __('This tab fell out of step with the server, so saving stopped.')],
])
const LASTING_STOPS = new Set(['browser'])

const PAUSE_MESSAGES = new Map<string, () => string>([
  [
    'upload_refused',
    () => __("Your network is refusing uploads, so your latest changes aren't saved."),
  ],
])

const isSafeOnDevice = (s: RoomStatus) => s.isKeptOnDevice && !s.hasCopyFailed

function keepOpen(s: RoomStatus): string {
  if (!s.unsentCount || isSafeOnDevice(s)) return ''
  if (s.hasCopyFailed)
    return ' ' + __("Unsent changes couldn't be kept on this device, so keep this tab open.")
  return ' ' + __('Keep this tab open.')
}

const withKeepOpen = (text: string, s: RoomStatus): Banner => ({ text: text + keepOpen(s) })

function keepOpenOrReload(text: string, reload: string, s: RoomStatus): Banner {
  if (keepOpen(s)) return withKeepOpen(text, s)
  return { text: `${text} ${reload}`, canReload: true }
}

function signedOut(s: RoomStatus): Banner {
  const signIn = {
    label: __('Sign in'),
    href: `/login?redirect-to=${encodeURIComponent(location.pathname)}`,
  }
  if (!s.unsentCount)
    return {
      text: __("You're signed out.") + ' ',
      link: signIn,
      after: ' ' + __('to keep editing.'),
    }
  return {
    text: __("You're signed out, so changes aren't saved.") + ' ',
    link: signIn,
    after: ' ' + __('to save them.') + keepOpen(s),
  }
}

const BLOCKED: Record<Blocked, (s: RoomStatus) => Banner> = {
  signed_out: signedOut,
  locked: (s) =>
    withKeepOpen(
      __("This spreadsheet was locked, so changes aren't saved. Unlock it to save them."),
      s,
    ),
  offline: (s) =>
    withKeepOpen(
      __("You're offline and this browser can't keep changes, so editing is paused."),
      s,
    ),
  stale_session: (s) =>
    keepOpenOrReload(__('You signed in again in another tab.'), __('Reload to keep saving.'), s),
  other_user: (s) =>
    keepOpenOrReload(__('Someone else is now signed in here.'), __('Reload to continue.'), s),
  lost_edit: (s) => withKeepOpen(__('You can no longer edit this spreadsheet.'), s),
  lost_read: (s) => withKeepOpen(__('You can no longer open this spreadsheet.'), s),
}

function stopped(s: RoomStatus): Banner {
  const known = s.stopReason && STOP_MESSAGES.has(s.stopReason)
  const reason = known ? STOP_MESSAGES.get(s.stopReason!)!() : __('Saving stopped in this tab.')
  if (keepOpen(s) || (s.stopReason && LASTING_STOPS.has(s.stopReason)))
    return withKeepOpen(reason, s)
  return keepOpenOrReload(reason, __('Reload to keep editing.'), s)
}

function held(s: RoomStatus): Banner {
  const text = __('This spreadsheet is read-only while an admin checks it.')
  if (!s.unsentCount) return { text }
  if (isSafeOnDevice(s))
    return {
      text: `${text} ${__("Your unsent changes are saved on this device and will be added once it's editable again.")}`,
    }
  return {
    text: `${text} ${__("Your unsent changes will be added once it's editable again.")}${keepOpen(s)}`,
  }
}

export function undoneChangeNotice(s: RoomStatus): string | null {
  if (s.stopReason !== 'document_full') return null
  return __('This change is too large for this sheet. Nothing was changed.')
}

export function bannerFor(s: RoomStatus): Banner | null {
  if (s.blockReason) return BLOCKED[s.blockReason](s)
  if (undoneChangeNotice(s)) return null
  if (s.stopReason) return stopped(s)
  if (s.hasNewerSchema)
    return keepOpenOrReload(
      __('This spreadsheet was edited in a newer version of Sheets.'),
      __('Reload to keep editing.'),
      s,
    )
  if (s.holdReason) return held(s)
  if (s.isRestoring)
    return {
      text: __(
        'Someone is restoring a version of this spreadsheet. You can edit again once it is done.',
      ),
    }
  if (s.pauseReason && PAUSE_MESSAGES.has(s.pauseReason)) {
    const text = PAUSE_MESSAGES.get(s.pauseReason)!()
    if (isSafeOnDevice(s)) return { text: `${text} ${__("They're kept on this device.")}` }
    return { text: text + keepOpen(s) }
  }
  if (s.saveState === 'failed') return stopped(s)
  if (s.isAtLimit) return { text: __('This sheet is full: delete some data to keep editing.') }
  if (s.liveState === 'polling')
    return { text: __("Live updates are unavailable, so others' changes show up late.") }
  return null
}

export function upgradingBanner(): Banner {
  return {
    text: __(
      'This spreadsheet is being upgraded for editing together. It is read-only until then.',
    ),
  }
}

export function notConvertedBanner(source: string | null): Banner {
  const text = source
    ? __("{0} couldn't be converted to a sheet. It's shown read-only and nothing was changed.", [
        source,
      ])
    : __(
        "This spreadsheet couldn't be converted to a sheet. It's shown read-only and nothing was changed.",
      )
  return { text }
}

export function notUpgradedBanner(outcome: string | null, reason: string | null): Banner {
  const text =
    outcome === 'too_large'
      ? __('This spreadsheet is too large to edit together, so it stays read-only.')
      : __("This spreadsheet couldn't be upgraded, so it stays read-only.")
  return { text: reason ? `${text} ${__('Reason: {0}.', [reason])}` : text }
}
