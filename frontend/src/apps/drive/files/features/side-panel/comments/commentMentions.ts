export interface PickedPerson {
  user: string
  label: string
}

export interface CommentPart {
  text: string
  user: string | null
}

interface MentionQuery {
  query: string
  start: number
}

const QUERY_BEFORE_CARET = /(?:^|[\s(])@([^\s@]*)$/
const TOKEN = /@\[([^\]\r\n]{1,140})\]/g
const SPECIAL = /[.*+?^${}()|[\]\\]/g
const IME_KEY_CODE = 229

export function isComposing(event: KeyboardEvent) {
  return event.isComposing || event.keyCode === IME_KEY_CODE
}

export function submitOnEnter(event: KeyboardEvent, submit: () => unknown) {
  if (event.shiftKey || isComposing(event)) return
  event.preventDefault()
  void submit()
}

export function mentionQuery(text: string, caret: number): MentionQuery | null {
  const match = QUERY_BEFORE_CARET.exec(text.slice(0, caret))
  if (!match) {
    return null
  }

  const [, query = ''] = match
  return { query, start: caret - query.length - 1 }
}

export function labelFor(user: string, name: string, picked: PickedPerson[]) {
  const same = picked.find((other) => other.user === user)
  if (same) {
    return same.label
  }

  const label = name.trim()
  const isTaken = picked.some((other) => other.label === label)
  if (isTaken || !label) {
    return user
  }

  return label
}

export function pickedIn(content: string, nameOf: (user: string) => string, mentions?: string[]) {
  const picked: PickedPerson[] = []
  for (const [, user = ''] of content.matchAll(TOKEN)) {
    let mentioned: string | undefined = user
    if (mentions) {
      mentioned = mentions.find((mention) => mention.toLowerCase() === user.toLowerCase())
    }

    if (mentioned === undefined) {
      continue
    }

    const label = labelFor(user, nameOf(mentioned), picked)
    picked.push({ user, label })
  }

  return picked
}

export function fromTokens(text: string, picked: PickedPerson[]) {
  const labels = new Map(picked.map((person) => [person.user, person.label]))
  return text.replace(TOKEN, (token, user: string) => {
    const label = labels.get(user)
    if (!label) {
      return token
    }

    return `@${label}`
  })
}

function labelPattern(picked: PickedPerson[]) {
  const labels = [...new Set(picked.map((person) => person.label))]
    .sort((first, second) => second.length - first.length)
    .map((label) => label.replace(SPECIAL, '\\$&'))
  const alternatives = labels.join('|')
  return new RegExp(`@(${alternatives})(?![\\p{L}\\p{N}])`, 'gu')
}

export function toTokens(text: string, picked: PickedPerson[]) {
  if (!picked.length) {
    return text
  }

  const users = new Map(picked.map((person) => [person.label, person.user]))
  return text.replace(labelPattern(picked), (_name, label: string) => {
    const user = users.get(label)
    return `@[${user}]`
  })
}

export function mentionedIn(content: string) {
  return [...new Set(Array.from(content.matchAll(TOKEN), ([, user = '']) => user))]
}

export function toParts(content: string, mentions?: string[]): CommentPart[] {
  const parts: CommentPart[] = []
  let from = 0
  for (const match of content.matchAll(TOKEN)) {
    const [token, user = ''] = match
    let mentioned: string | undefined = user
    if (mentions) {
      mentioned = mentions.find((mention) => mention.toLowerCase() === user.toLowerCase())
    }

    if (mentioned === undefined) {
      continue
    }

    parts.push(
      { text: content.slice(from, match.index), user: null },
      { text: token, user: mentioned },
    )
    from = match.index + token.length
  }

  parts.push({ text: content.slice(from), user: null })
  return parts.filter((part) => part.text)
}
