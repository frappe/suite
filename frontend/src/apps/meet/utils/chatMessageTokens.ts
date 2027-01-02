export type ChatMessageToken =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; url: string }

const URL_REGEX = /https?:\/\/[^\s<>]+/g
const CLOSING_PUNCTUATION = '.,;:!?\'"’”…'
const BRACKETS = ['()', '[]', '{}']
const ALLOWED_SCHEMES = new Set(['http:', 'https:'])

export function tokenizeChatMessage(message: string): ChatMessageToken[] {
  const tokens: ChatMessageToken[] = []
  let cursor = 0
  for (const match of message.matchAll(URL_REGEX)) {
    const start = match.index ?? 0
    if (start > cursor) {
      tokens.push({ type: 'text', text: message.slice(cursor, start) })
    }
    const raw = withoutTrailingPunctuation(match[0])
    tokens.push(toLinkToken(raw))
    cursor = start + raw.length
  }
  if (cursor < message.length) {
    tokens.push({ type: 'text', text: message.slice(cursor) })
  }
  return tokens
}

function withoutTrailingPunctuation(url: string): string {
  const unopened = new Map(
    BRACKETS.map(([opening, closing]) => [closing, count(url, closing) - count(url, opening)]),
  )
  let end = url.length
  while (end > 0) {
    const last = url[end - 1]
    const excess = unopened.get(last) ?? 0
    if (excess > 0) unopened.set(last, excess - 1)
    else if (!CLOSING_PUNCTUATION.includes(last)) break
    end -= 1
  }
  return url.slice(0, end)
}

function count(url: string, character: string): number {
  return url.split(character).length - 1
}

function toLinkToken(raw: string): ChatMessageToken {
  try {
    const parsed = new URL(raw)
    if (ALLOWED_SCHEMES.has(parsed.protocol)) {
      return { type: 'link', text: raw, url: parsed.href }
    }
  } catch {}
  return { type: 'text', text: raw }
}
