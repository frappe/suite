import * as yjs from 'yjs'

export const ANCHOR_LIMIT = 255
const QUOTE_LIMIT = 150
export const DOCUMENT_ANCHOR = 'document'

export type ThreadAnchor =
  | { kind: 'document' }
  | { kind: 'text'; start: yjs.RelativePosition; end: yjs.RelativePosition; quote: string }
  | { kind: 'deleted'; quote: string }
  | { kind: 'unplaced' }

interface StoredAnchor {
  v: 1
  s: string
  e: string
  q: string
}

export function encodeAnchor(
  start: yjs.RelativePosition,
  end: yjs.RelativePosition,
  quote: string,
): string {
  const stored: StoredAnchor = {
    v: 1,
    s: toBase64(yjs.encodeRelativePosition(start)),
    e: toBase64(yjs.encodeRelativePosition(end)),
    q: '',
  }
  const characters = [...quote].slice(0, QUOTE_LIMIT)
  let anchor = JSON.stringify({ ...stored, q: characters.join('') })
  while ([...anchor].length > ANCHOR_LIMIT && characters.length) {
    characters.pop()
    anchor = JSON.stringify({ ...stored, q: characters.join('') })
  }

  return anchor
}

export function readAnchor(anchor: string): ThreadAnchor {
  if (anchor === DOCUMENT_ANCHOR) {
    return { kind: 'document' }
  }

  let value: unknown
  try {
    value = JSON.parse(anchor)
  } catch {
    return { kind: 'unplaced' }
  }

  return readStoredAnchor(value)
}

function readStoredAnchor(stored: unknown): ThreadAnchor {
  if (
    !stored ||
    typeof stored !== 'object' ||
    !('v' in stored) ||
    !('q' in stored) ||
    stored.v !== 1 ||
    typeof stored.q !== 'string'
  ) {
    return { kind: 'unplaced' }
  }

  const startBytes = 's' in stored ? stored.s : undefined
  const endBytes = 'e' in stored ? stored.e : undefined
  if (startBytes === undefined && endBytes === undefined) {
    return { kind: 'deleted', quote: stored.q }
  }

  if (typeof startBytes !== 'string' || typeof endBytes !== 'string') {
    return { kind: 'unplaced' }
  }

  try {
    const start = yjs.decodeRelativePosition(fromBase64(startBytes))
    const end = yjs.decodeRelativePosition(fromBase64(endBytes))
    return { kind: 'text', start, end, quote: stored.q }
  } catch {
    return { kind: 'unplaced' }
  }
}

export function anchorQuote(anchor: string) {
  const read = readAnchor(anchor)
  if (read.kind !== 'text') {
    return ''
  }

  return read.quote
}

export function anchorEnds(anchor: string): yjs.ID[] {
  const read = readAnchor(anchor)
  if (read.kind !== 'text') {
    return []
  }

  const ends: yjs.ID[] = []
  for (const position of [read.start, read.end]) {
    const id = heldId(position)
    if (id) {
      ends.push(id)
    }
  }

  return ends
}

export function heldId(position: yjs.RelativePosition) {
  return position.item ?? position.type
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
