import { DRIVE_ROLES, formatDriveBytes, type DriveNotification } from '@/apps/drive'
import { agentAuthor } from '@/platform/collab/agentMark'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

type ActivityNotification = Extract<DriveNotification, { activity: unknown }>
type Action = ActivityNotification['activity']['action']

export type SentencePart = { text: string; strong: boolean }

type Sentence = (
  actor: string,
  title: string,
  notification: ActivityNotification,
  reader: string | undefined,
) => SentencePart[]

const SENTENCES: Record<Action, Sentence> = {
  create: (actor, title) => parts(__('{0} created {1}'), [actor, title]),
  rename: (actor, title) => parts(__('{0} renamed {1}'), [actor, title]),
  move: (actor, title) => parts(__('{0} moved {1}'), [actor, title]),
  edit: (actor, title) => parts(__('{0} edited {1}'), [actor, title]),
  comment: (actor, title, { activity }, reader) => {
    const mentions = activity.detail.mentions
    return Array.isArray(mentions) && mentions.includes(reader)
      ? parts(__('{0} mentioned you in {1}'), [actor, title])
      : parts(__('{0} commented on {1}'), [actor, title])
  },
  trash: (actor, title) => parts(__('{0} moved {1} to Trash'), [actor, title]),
  restore: (actor, title) => parts(__('{0} restored {1}'), [actor, title]),
  delete: (actor, title) => parts(__('{0} deleted {1}'), [actor, title]),
  share_add: (actor, title, { activity }) => {
    const sentence = SHARED.get(String(activity.detail.new_role))
    return sentence ? parts(sentence(), [actor, title]) : removed(actor, title)
  },
  share_edit: (actor, title, { activity }) => {
    const sentence = ACCESS_GIVEN.get(String(activity.detail.new_role))
    return sentence ? parts(sentence(), [actor, title]) : removed(actor, title)
  },
  share_remove: (actor, title) => removed(actor, title),
}

const SHARED = new Map<string, () => string>(
  Object.entries({
    [DRIVE_ROLES.read]: () => __('{0} shared {1} with you to view'),
    [DRIVE_ROLES.comment]: () => __('{0} shared {1} with you to comment'),
    [DRIVE_ROLES.upload]: () => __('{0} shared {1} with you to upload'),
    [DRIVE_ROLES.edit]: () => __('{0} shared {1} with you to edit'),
    [DRIVE_ROLES.manage]: () => __('{0} shared {1} with you to manage'),
  }),
)
const ACCESS_GIVEN = new Map<string, () => string>(
  Object.entries({
    [DRIVE_ROLES.read]: () => __('{0} gave you view access to {1}'),
    [DRIVE_ROLES.comment]: () => __('{0} gave you comment access to {1}'),
    [DRIVE_ROLES.upload]: () => __('{0} gave you upload access to {1}'),
    [DRIVE_ROLES.edit]: () => __('{0} gave you edit access to {1}'),
    [DRIVE_ROLES.manage]: () => __('{0} gave you manage access to {1}'),
  }),
)

export function notificationParts(
  notification: DriveNotification,
  reader?: string,
): SentencePart[] {
  if ('message' in notification) {
    const { template, subject, names } = notification.message
    return parts(template ?? subject, names)
  }
  if ('download' in notification) {
    const { title, status } = notification.download
    if (status === 'Failed') return parts(__('Could not prepare {0}'), [title])
    if (status === 'Expired')
      return parts(__('{0} has expired. Download the items again.'), [title])
    return parts(__('{0} is ready to download'), [title])
  }
  const sentence = SENTENCES[notification.activity.action]
  const actor = agentAuthor(notification.actor.full_name, notification.activity.agent)
  return sentence(actor, notification.node_title, notification, reader)
}

export function notificationSentence(notification: DriveNotification, reader?: string): string {
  return notificationParts(notification, reader)
    .map((part) => part.text)
    .join('')
}

export function notificationExcerpt(
  notification: DriveNotification,
  now = new Date(),
): string | null {
  if ('message' in notification) return notification.message.detail
  if ('download' in notification) return downloadDetails(notification.download, now)
  if (notification.activity.action !== 'comment') return null
  const excerpt = notification.activity.detail.excerpt
  return typeof excerpt === 'string' && excerpt.trim() ? excerpt : null
}

export function notificationAt(notification: DriveNotification): string | null {
  return notification.creation || ('activity' in notification ? notification.activity.at : null)
}

export function notificationTime(value: string | null | undefined, now = new Date()): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.round((date.getTime() - now.getTime()) / 1_000)
  const absolute = Math.abs(seconds)
  const [amount, unit]: [number, Intl.RelativeTimeFormatUnit] =
    absolute < 60
      ? [seconds, 'second']
      : absolute < 3_600
        ? [Math.round(seconds / 60), 'minute']
        : absolute < 86_400
          ? [Math.round(seconds / 3_600), 'hour']
          : [Math.round(seconds / 86_400), 'day']
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(amount, unit)
}

type DownloadNotice = Extract<DriveNotification, { download: unknown }>['download']

export function isDownloadExpired(download: DownloadNotice, now = new Date()): boolean {
  return !!download.expires_at && new Date(download.expires_at).getTime() <= now.getTime()
}

function downloadDetails(download: DownloadNotice, now: Date): string | null {
  if (download.status !== 'Ready') return download.error
  if (isDownloadExpired(download, now)) return __('Expired')
  const expires = download.expires_at ? new Date(download.expires_at) : null
  const size = download.size === null ? null : formatDriveBytes(download.size)
  if (!expires || Number.isNaN(expires.getTime())) return size
  const until = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: userTimeZone(),
  }).format(expires)
  return size ? __('{0} · Available until {1}', [size, until]) : __('Available until {0}', [until])
}

function removed(actor: string, title: string): SentencePart[] {
  return parts(__('{0} removed your access to {1}'), [actor, title])
}

function parts(sentence: string, names: readonly string[]): SentencePart[] {
  return sentence
    .split(/(\{\d+\})/)
    .filter(Boolean)
    .map((piece) => {
      const slot = /^\{(\d+)\}$/.exec(piece)
      const name = slot ? names[Number(slot[1])] : undefined
      return name === undefined ? { text: piece, strong: false } : { text: name, strong: true }
    })
}
