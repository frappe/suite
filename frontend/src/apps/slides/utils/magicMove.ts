import { transitionKey } from '@/apps/slides/utils/transitionKey'

export interface MovingElement {
  readonly id: string
  readonly type?: unknown
  readonly refId?: unknown
  readonly content?: unknown
  readonly src?: unknown
  readonly shapeType?: unknown
  readonly left?: unknown
  readonly top?: unknown
  readonly width?: unknown
  readonly height?: unknown
}

interface Candidate {
  readonly from: MovingElement
  readonly to: MovingElement
  readonly gap: number
}

type Signature = (element: MovingElement) => unknown

const BLOCKS = new Set(['P', 'LI', 'DIV', 'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
const HALF = 0.5

function wordsOf(node: Node): string {
  if (node.nodeType == Node.TEXT_NODE) {
    return node.nodeValue ?? ''
  }

  const inner = Array.from(node.childNodes, wordsOf).join('')
  const isBlock = node instanceof Element && BLOCKS.has(node.tagName)
  const padded = ` ${inner} `
  return isBlock ? padded : inner
}

function plainWords(content: unknown) {
  if (typeof content != 'string') {
    return ''
  }

  const body = new DOMParser().parseFromString(content, 'text/html').body
  return wordsOf(body).replaceAll('​', '').replace(/\s+/g, ' ').trim()
}

function nonEmpty(value: unknown) {
  return typeof value == 'string' && value ? value : null
}

function sameness(element: MovingElement) {
  if (element.type == 'text') {
    return nonEmpty(plainWords(element.content))
  }

  if (element.type == 'image' || element.type == 'video') {
    return nonEmpty(element.src)
  }

  if (element.type == 'shape') {
    return nonEmpty(element.shapeType)
  }

  return null
}

function size(value: unknown) {
  return Number(value) || 0
}

function centreOf(element: MovingElement) {
  return {
    x: size(element.left) + size(element.width) * HALF,
    y: size(element.top) + size(element.height) * HALF,
  }
}

function distance(from: MovingElement, to: MovingElement) {
  const start = centreOf(from)
  const end = centreOf(to)
  return Math.hypot(start.x - end.x, start.y - end.y)
}

function candidatesFor(
  from: MovingElement,
  marks: ReadonlyMap<MovingElement, unknown>,
  mark: unknown,
): Candidate[] {
  if (mark == null) {
    return []
  }

  return Array.from(marks).flatMap(([other, otherMark]) => {
    if (other.type != from.type || otherMark !== mark) {
      return []
    }

    return [{ from, to: other, gap: distance(from, other) }]
  })
}

function pairBy(
  from: readonly MovingElement[],
  to: readonly MovingElement[],
  signature: Signature,
  pairs: Map<string, string>,
) {
  const taken = new Set(pairs.values())
  const open = to.filter((element) => !taken.has(element.id))
  const marks = new Map(open.map((element) => [element, signature(element)]))
  const candidates = from
    .filter((element) => !pairs.has(element.id))
    .flatMap((element) => candidatesFor(element, marks, signature(element)))
    .sort((first, second) => first.gap - second.gap)

  for (const candidate of candidates) {
    if (pairs.has(candidate.from.id) || taken.has(candidate.to.id)) {
      continue
    }

    pairs.set(candidate.from.id, candidate.to.id)
    taken.add(candidate.to.id)
  }
}

function isMovable(element: MovingElement) {
  return element.type != 'table'
}

export function keepOrigins<T extends { id: string; type?: unknown; refId?: unknown }>(
  elements: T[],
) {
  for (const element of elements) {
    if (isMovable(element)) {
      element.refId = transitionKey(element)
    }
  }

  return elements
}

export function matchElements(
  from: readonly MovingElement[],
  to: readonly MovingElement[],
): ReadonlyMap<string, string> {
  const fromMovable = from.filter(isMovable)
  const toMovable = to.filter(isMovable)

  const pairs = new Map<string, string>()
  pairBy(fromMovable, toMovable, transitionKey, pairs)
  pairBy(fromMovable, toMovable, sameness, pairs)
  return pairs
}
