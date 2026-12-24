import type { DropdownOptions } from 'frappe-ui'

import type { DocumentThread } from '@/apps/drive'
import { agentAuthor } from '@/platform/collab/agentMark'
import { dayOrTime } from '@/platform/collab/versionDates'
import { translate as __ } from '@/platform/translation'

import { toParts } from './commentMentions'

type ThreadComment = DocumentThread['comments'][number]

const EDIT_AFTER_MS = 1000
const EXCERPT_LENGTH = 80
const MAX_REPLIERS = 3

interface Stamped {
  creation: string | null
  modified: string | null
}

export function isEdited(comment: Stamped) {
  if (!comment.creation || !comment.modified) {
    return false
  }

  const gap = new Date(comment.modified).getTime() - new Date(comment.creation).getTime()
  return gap > EDIT_AFTER_MS
}

export function commentExcerpt(
  content: string,
  mentions: string[],
  nameOf: (user: string) => string,
) {
  const parts = toParts(content, mentions)
  const text = parts
    .map((part) => (part.user ? `@${nameOf(part.user)}` : part.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= EXCERPT_LENGTH) {
    return text
  }

  return `${text.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…`
}

export function lastComment(thread: DocumentThread) {
  return thread.comments.at(-1)!
}

export function replies(thread: DocumentThread) {
  return thread.comments.slice(1)
}

export function repliers(thread: DocumentThread) {
  const seen = new Map<string, ThreadComment>()
  for (const reply of replies(thread)) {
    const key = reply.author_name?.trim() || reply.author || ''
    if (!seen.has(key)) {
      seen.set(key, reply)
    }
  }

  return [...seen.values()].slice(0, MAX_REPLIERS)
}

export function repliesLabel(thread: DocumentThread) {
  const count = replies(thread).length
  if (count === 1) {
    return __('1 reply')
  }

  return __('{0} replies', [count])
}

export function authorImage(comment: ThreadComment) {
  if (comment.author_name?.trim()) {
    return undefined
  }

  return comment.person?.user_image ?? undefined
}

export function authorLabel(comment: ThreadComment) {
  return comment.author_name?.trim() || comment.person?.full_name || comment.author || 'Someone'
}

export function authorText(comment: ThreadComment) {
  return agentAuthor(authorLabel(comment), comment.agent)
}

export function commentTime(comment: ThreadComment) {
  if (isEdited(comment)) {
    const time = dayOrTime(comment)
    const edited = __('(edited)')
    return `${time} ${edited}`
  }

  return dayOrTime(comment)
}

interface ChangeRights {
  canComment: boolean
  canShare: boolean
  user: string | undefined
  isUnsent: (name: string) => boolean
}

function isOwnComment(comment: ThreadComment, user: string | undefined) {
  return !!user && user !== 'Guest' && comment.author === user
}

export function commentMenu(
  comment: ThreadComment,
  rights: ChangeRights,
  onEdit: () => void,
  onDelete: () => void,
): DropdownOptions | undefined {
  if (!rights.canComment || rights.isUnsent(comment.name)) {
    return undefined
  }

  const remove = { label: __('Delete'), icon: 'lucide-trash-2', onClick: onDelete }
  if (isOwnComment(comment, rights.user)) {
    return [{ label: __('Edit'), icon: 'lucide-pencil', onClick: onEdit }, remove]
  }

  if (rights.canShare) {
    return [remove]
  }

  return undefined
}

export function resolveLabel(thread: DocumentThread) {
  if (thread.resolved) {
    return __('Reopen')
  }

  return __('Resolve')
}

export function resolveIcon(thread: DocumentThread) {
  if (thread.resolved) {
    return 'lucide-rotate-ccw'
  }

  return 'lucide-check'
}
