import type { DocumentThread } from '@/apps/drive'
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
