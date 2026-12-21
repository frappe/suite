import { toParts } from './commentMentions'

const EDIT_AFTER_MS = 1000
const EXCERPT_LENGTH = 80

export const QUOTE_BAR = { borderLeft: '2px solid var(--ink-amber-4)', paddingLeft: '8px' }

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
