import type { RestoreResult, VersionRestored } from '@/platform/collab'
import { fullName, lookUp } from '@/platform/collab/names'
import { dayOrTime, versionTime } from '@/platform/collab/versionDates'
import { translate as __ } from '@/platform/translation'

export type FileNoun = 'document' | 'presentation'

export interface RestoreNotice {
  isRestored: boolean
  message: string
  canDownload?: boolean
  detail?: string
}

const RESTORE_EVERY_SECONDS = 60

const LINES = {
  document: {
    unchanged: () => __('The document already matches this version'),
    openOne: (name: string) =>
      __('{0} has this document open now and will be told you restored it.', [name]),
    openMany: (names: string) =>
      __('{0} have this document open now and will be told you restored it.', [names]),
    restoredEarlier: (who: string) => __('{0} restored an earlier version of this document', [who]),
  },
  presentation: {
    unchanged: () => __('The presentation already matches this version'),
    openOne: (name: string) =>
      __('{0} has this presentation open now and will be told you restored it.', [name]),
    openMany: (names: string) =>
      __('{0} have this presentation open now and will be told you restored it.', [names]),
    restoredEarlier: (who: string) =>
      __('{0} restored an earlier version of this presentation', [who]),
  },
}

const REFUSALS = new Map<string, () => string>(
  Object.entries({
    restoring: () => __('Someone else is restoring. Try again soon.'),
    behind: () => __('This tab is still catching up. Try again in a moment.'),
    milestone_failed: () => __('Could not save the current state, so nothing was restored'),
    paused: () => __('Saving is paused, so nothing was restored'),
  }),
)

export function refusedNotice(reason: string | null): RestoreNotice {
  const notice: RestoreNotice = {
    isRestored: false,
    message: __("This version can't be restored"),
    canDownload: true,
  }
  if (reason) {
    notice.detail = __('Reason: {0}.', [reason])
  }

  return notice
}

export function noticeFor(result: RestoreResult, noun: FileNoun): RestoreNotice {
  if (result.outcome === 'landed') {
    return { isRestored: true, message: __('Version restored') }
  }

  if (result.outcome === 'unchanged') {
    return { isRestored: true, message: LINES[noun].unchanged() }
  }

  if (result.outcome === 'unsent') {
    return {
      isRestored: false,
      message: __('Your changes are still saving. Try again in a moment.'),
    }
  }

  if (result.refusal === 'restore_recent') {
    const wait = result.retryS ?? RESTORE_EVERY_SECONDS
    return {
      isRestored: false,
      message: __('A restore just ran. Try again in {0} seconds.', [wait]),
    }
  }

  const refusal = result.refusal ?? ''
  const explain = REFUSALS.get(refusal)
  if (explain) return { isRestored: false, message: explain() }

  return { isRestored: false, message: __('The version was not restored') }
}

export function othersPresentWarning(
  people: { id: string; name: string }[],
  me: string,
  noun: FileNoun,
) {
  const others = people.filter((person) => person.id !== me)
  const names = [...new Set(others.map((person) => person.name))]
  if (!names.length) {
    return ''
  }

  const listed = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(names)
  if (names.length === 1) {
    return LINES[noun].openOne(listed)
  }

  return LINES[noun].openMany(listed)
}

export async function restoredByOther({ by, version }: VersionRestored, noun: FileNoun) {
  if (by) {
    await lookUp(by)
  }

  const who = by ? fullName(by) : __('Someone')
  if (!version) {
    return LINES[noun].restoredEarlier(who)
  }

  if (version.label) {
    return __('{0} restored the version “{1}”', [who, version.label])
  }

  const taken = { creation: version.takenAt }
  const day = dayOrTime(taken)
  const time = versionTime(taken)
  const when = day === time ? time : `${day}, ${time}`
  return __('{0} restored the version from {1}', [who, when])
}
