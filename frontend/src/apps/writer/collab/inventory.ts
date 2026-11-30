import { XmlElement, XmlFragment, XmlText, type XmlHook } from 'yjs'

export const OVERLAP_SUFFIX = /--[a-zA-Z0-9+/=]{8}$/

type Entry = [string, unknown]

interface Insert {
  insert: unknown
  attributes?: Record<string, unknown>
}

export interface Character {
  char: string
  entries: Entry[]
}

export interface Piece {
  name: string
  entries: Entry[]
}

export interface Inventory {
  characters: Character[]
  elements: Piece[]
}

function entriesOf(attributes: Record<string, unknown> = {}): Entry[] {
  return Object.entries(attributes)
    .filter(([, value]) => value != null)
    .map(([key, value]) => [key.replace(OVERLAP_SUFFIX, ''), value])
}

function addText(text: XmlText, found: Inventory) {
  const inserts: Insert[] = text.toDelta()
  for (const { insert, attributes } of inserts) {
    const entries = entriesOf(attributes)
    if (typeof insert !== 'string') {
      found.elements.push({ name: '#embed', entries })
      continue
    }

    for (const char of insert) {
      found.characters.push({ char, entries })
    }
  }
}

function addType(
  type: XmlElement | XmlFragment | XmlText | XmlHook,
  skipped: ReadonlySet<unknown>,
  found: Inventory,
) {
  if (skipped.has(type)) {
    return
  }

  if (type instanceof XmlText) {
    addText(type, found)
    return
  }

  if (!(type instanceof XmlElement || type instanceof XmlFragment)) {
    return
  }

  if (type instanceof XmlElement) {
    found.elements.push({ name: type.nodeName, entries: entriesOf(type.getAttributes()) })
  }

  for (const child of type.toArray()) {
    addType(child, skipped, found)
  }
}

export function inventory(body: XmlFragment, skipped: ReadonlySet<unknown> = new Set()) {
  const found: Inventory = { characters: [], elements: [] }
  addType(body, skipped, found)
  return found
}

const FORMATTING_TAGS = new Set([
  'a',
  'b',
  'big',
  'cite',
  'code',
  'del',
  'em',
  'font',
  'i',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'small',
  'span',
  'strike',
  'strong',
  'sub',
  'sup',
  'u',
])

const DRAWN_AS = new Map([
  ['b', 'strong'],
  ['i', 'em'],
  ['del', 's'],
  ['strike', 's'],
])

const COLOUR_PROPS = new Set(['color', 'background-color'])

export const NOISE_ATTRIBUTES = ['spellcheck', 'loading']

const NOISE_STYLE = /^mso-/

const UNREAD_PROPERTIES = new Set(['border-image'])

const BOOLEAN_ATTRIBUTES = new Map([
  ['video', 'controls'],
  ['input', 'checked'],
])

const UNCOMPARED_ATTRIBUTES = new Set(['class', 'style', ...NOISE_ATTRIBUTES])

const RELATIVE_SIZE = /\d(?:em|ex|ch|%)|^(?:smaller|larger)\b/i

const RESETTABLE = ['font-size', 'font-family', 'line-height']
const RESET = /^(?:inherit|unset|revert)\b/i

type AtomName = (element: Element) => string | undefined

function withPriority(value: string, priority: string) {
  if (!priority) {
    return value
  }

  return `${value} !${priority}`
}

function styleOf(element: Element) {
  if (!(element instanceof HTMLElement) && !(element instanceof SVGElement)) return {}
  const { style } = element
  const found: Record<string, unknown> = {}
  for (const property of style) {
    let value = style.getPropertyValue(property)
    if (property === 'font-family') {
      value = value.replace(/['"]+/g, '')
    }

    const priority = style.getPropertyPriority(property)
    if (!COLOUR_PROPS.has(property)) {
      found[property] = withPriority(value, priority)
    } else if (value !== 'inherit') {
      found[property] = priority || true
    }
  }

  return found
}

function classOf(element: Element) {
  return Object.fromEntries([...element.classList].map((token) => [token, true]))
}

function attributesOf(element: Element): Entry[] {
  const flag = BOOLEAN_ATTRIBUTES.get(element.localName)
  const entries = [...element.attributes].flatMap<Entry>(({ name, value }) =>
    !UNCOMPARED_ATTRIBUTES.has(name) && name !== flag ? [[name, value]] : [],
  )
  if (flag) {
    entries.push([flag, element.hasAttribute(flag)])
  }

  if (element.classList.length) {
    entries.push(['class', classOf(element)])
  }

  const style = styleOf(element)
  if (Object.keys(style).length) {
    entries.push(['style', style])
  }

  return entries
}

function withFormat(formats: FormatEntry[], element: Element): FormatEntry[] {
  if (element.localName === 'span') {
    return withSpan(formats, element)
  }

  const name = DRAWN_AS.get(element.localName) ?? element.localName
  return [...formats, [name, Object.fromEntries(attributesOf(element))]]
}

function withSpan(formats: FormatEntry[], element: Element) {
  const { 'background-color': background, ...style } = styleOf(element)
  const span: DomAttributes = Object.fromEntries(
    attributesOf(element).filter(([name]) => name !== 'style'),
  )
  if (Object.keys(style).length) {
    span.style = style
  }

  const lit = withHighlight(formats, background)
  if (!Object.keys(span).length) {
    return lit
  }

  return withFolded(lit, span)
}

function withHighlight(formats: FormatEntry[], background: unknown): FormatEntry[] {
  if (background === undefined) {
    return formats
  }

  return [...formats, ['mark', { style: { 'background-color': background } }]]
}

type Attributes = Record<string, unknown>
interface DomAttributes extends Attributes {
  style?: Attributes
}
type FormatEntry = [name: string, attributes: DomAttributes]

function isFoldable(outer: DomAttributes, inner: DomAttributes) {
  const outerStyle = outer.style ?? {}
  const innerStyle = inner.style ?? {}
  const isShared = Object.keys(inner).some((name) => name !== 'style' && name in outer)
  const isRecoloured = Object.keys(innerStyle).some(
    (name) => COLOUR_PROPS.has(name) && name in outerStyle,
  )
  const isRelative =
    'font-size' in outerStyle && RELATIVE_SIZE.test(String(innerStyle['font-size'] ?? ''))
  const isReset = RESETTABLE.some(
    (name) => name in outerStyle && RESET.test(String(innerStyle[name] ?? '')),
  )
  return !isShared && !isRecoloured && !isRelative && !isReset
}

function withFolded(formats: FormatEntry[], span: DomAttributes): FormatEntry[] {
  const at = formats.map(([name]) => name).lastIndexOf('span')
  const outer = formats[at]?.[1]
  if (!outer || !isFoldable(outer, span)) {
    return [...formats, ['span', span]]
  }

  const folded = { ...outer, ...span }
  if (outer.style && span.style) {
    folded.style = { ...outer.style, ...span.style }
  }

  const result = [...formats]
  result[at] = ['span', folded]
  return result
}

function addDomText(text: string, formats: FormatEntry[], found: Inventory) {
  for (const char of text) {
    if (!/[ \t\n\r\f]/.test(char)) {
      found.characters.push({ char, entries: formats })
    }
  }
}

function addElement(
  element: Element,
  formats: FormatEntry[],
  atomName: AtomName,
  found: Inventory,
) {
  const name = atomName(element)
  let inner = formats
  if (name) {
    found.elements.push({ name, entries: attributesOf(element) })
  } else if (FORMATTING_TAGS.has(element.localName)) {
    inner = withFormat(formats, element)
  } else {
    found.elements.push({ name: element.localName, entries: attributesOf(element) })
  }

  for (const child of element.childNodes) {
    addDomNode(child, inner, atomName, found)
  }
}

function addDomNode(node: Node, formats: FormatEntry[], atomName: AtomName, found: Inventory) {
  if (node.nodeType === Node.TEXT_NODE) {
    addDomText(node.textContent ?? '', formats, found)
  } else if (node instanceof Element) {
    addElement(node, formats, atomName, found)
  }
}

export function domInventory(root: ParentNode, atomName: AtomName) {
  const found: Inventory = { characters: [], elements: [] }
  for (const child of root.childNodes) {
    addDomNode(child, [], atomName, found)
  }

  return found
}

function propertyOf(piece: string) {
  const colon = piece.indexOf(':')
  if (colon < 0) {
    return null
  }

  return piece.slice(0, colon).trim().toLowerCase()
}

interface StylePiece {
  piece: string
  name: string | null
  value: string
  priority: string
  longhands: [string, string, string][]
}

function isLonghand(scratch: CSSStyleDeclaration, name: string, value: string) {
  scratch.cssText = ''
  scratch.setProperty(name, value)
  return scratch.length === 1
}

function parsedPiece(scratch: CSSStyleDeclaration, text: string): StylePiece {
  const piece = text.trim()
  const name = propertyOf(piece)
  if (!name) {
    return { piece, name, value: '', priority: '', longhands: [] }
  }

  scratch.cssText = piece
  const value = scratch.getPropertyValue(name)
  const priority = scratch.getPropertyPriority(name)
  const listed = [...scratch].map((property): [string, string, string] => [
    property,
    scratch.getPropertyValue(property),
    scratch.getPropertyPriority(property),
  ])
  const longhands = listed.filter(([property, held]) => isLonghand(scratch, property, held))
  return { piece, name, value, priority, longhands }
}

function isLost({ piece, name, value, priority }: StylePiece) {
  const isImportant = /!\s*important\s*$/i.test(piece)
  const isUnread = !name || !value || UNREAD_PROPERTIES.has(name)
  return !!piece && (isUnread || (isImportant && priority !== 'important'))
}

function rebuiltStyle(element: HTMLElement, pieces: StylePiece[]) {
  const rebuilt = element.ownerDocument.createElement('div').style
  for (const [name, value, priority] of pieces.flatMap(({ longhands }) => longhands)) {
    if (priority || rebuilt.getPropertyPriority(name) !== 'important') {
      rebuilt.setProperty(name, value, priority)
    }
  }

  return rebuilt
}

function isRebuilt(element: HTMLElement, scratch: CSSStyleDeclaration, pieces: StylePiece[]) {
  const { style } = element
  const rebuilt = rebuiltStyle(element, pieces)
  return [...new Set([...style, ...rebuilt])].every((name) => {
    const value = style.getPropertyValue(name)
    const isSame =
      value === rebuilt.getPropertyValue(name) &&
      style.getPropertyPriority(name) === rebuilt.getPropertyPriority(name)
    return isSame || !isLonghand(scratch, name, value || rebuilt.getPropertyValue(name))
  })
}

function checkedStyle(element: HTMLElement) {
  const scratch = element.ownerDocument.createElement('div').style
  const pieces = (element.getAttribute('style') ?? '')
    .split(';')
    .map((text) => parsedPiece(scratch, text))
  return {
    lost: pieces.filter(isLost).map(({ piece }) => piece),
    isRebuilt: isRebuilt(element, scratch, pieces),
  }
}

export function rawStyles(root: ParentNode) {
  const checked = [...root.querySelectorAll<HTMLElement>('[style]')].map(checkedStyle)
  const lost = checked.flatMap((style) => style.lost)
  const noise = lost.flatMap((entry) => {
    const name = propertyOf(entry)
    return name !== null && NOISE_STYLE.test(name) ? [name] : []
  })
  return {
    isKept: noise.length === lost.length && checked.every((style) => style.isRebuilt),
    noise: [...new Set(noise)],
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function holdsValue(held: unknown, wanted: unknown): boolean {
  if (Array.isArray(wanted)) {
    return JSON.stringify(held) === JSON.stringify(wanted)
  }

  if (isPlainObject(wanted)) {
    return (
      isPlainObject(held) &&
      Object.entries(wanted).every(([key, inner]) => inner == null || holdsValue(held[key], inner))
    )
  }

  return Object.is(held, wanted)
}

function holdsEntries(held: Entry[], wanted: Entry[]) {
  const free = [...held]
  return wanted.every(([name, value]) => {
    const at = free.findIndex(([other, kept]) => other === name && holdsValue(kept, value))
    if (at < 0) {
      return false
    }

    free.splice(at, 1)
    return true
  })
}

function isSamePiece(held: Piece, wanted: Piece) {
  return held.name === wanted.name && holdsEntries(held.entries, wanted.entries)
}

function firstUnkeptPiece(source: Piece[], result: Piece[]) {
  let at = 0
  for (const piece of source) {
    while (at < result.length && !isSamePiece(result[at], piece)) {
      at += 1
    }

    if (at === result.length) {
      return piece
    }

    at += 1
  }

  return null
}

function firstChangedChar(source: Character[], result: Character[]) {
  const at = source.findIndex((character, index) => character.char !== result[index]?.char)
  if (at < 0 && source.length !== result.length) {
    return source.length
  }

  return at
}

export function unkept(source: Inventory, result: Inventory) {
  const missing: string[] = []
  const changedAt = firstChangedChar(source.characters, result.characters)
  if (changedAt >= 0) {
    missing.push(`text at ${changedAt}`)
  } else {
    const unformatted = source.characters.findIndex(
      (character, index) => !holdsEntries(result.characters[index].entries, character.entries),
    )
    if (unformatted >= 0) {
      missing.push(`formatting at ${unformatted}`)
    }
  }

  const piece = firstUnkeptPiece(source.elements, result.elements)
  if (piece) {
    missing.push(`element ${piece.name}`)
  }

  return missing
}
