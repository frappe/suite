import { generateJSON, type JSONContent } from '@tiptap/core'
import { XmlElement, XmlFragment, XmlText } from 'yjs'

import {
  isImportantBackground,
  isKeptCellStyle,
  parseCellBackground,
  parseCellStyle,
} from '@/apps/writer/extensions/cell-style'
import { writerSchema } from '@/apps/writer/schema'
import { rgbOf, squaredDistance, type Rgb } from '@/apps/writer/utils/css-colour'

const extensions = writerSchema()

export const DRIVE_INK = 'rgb(31, 39, 46)'

type Attributes = Record<string, unknown>

function isAttributes<Value>(value: Value): value is Value & Attributes {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

interface Run {
  insert: unknown
  attributes?: Attributes
}

const COLOUR_READS = {
  color: { tag: 'span', mark: 'textStyle', variable: 'prose-color' },
  'background-color': { tag: 'mark', mark: 'namedHighlight', variable: 'prose-highlight' },
}

type ColourProperty = keyof typeof COLOUR_READS

function isDriveInk(value: string) {
  return ['#1f272e', DRIVE_INK].includes(value.toLowerCase())
}

const paletteNames = new Map<string, unknown>()

function paletteName(property: ColourProperty, value: string) {
  const key = `${property} ${value}`
  if (value.includes(';')) {
    return null
  }

  if (paletteNames.has(key)) {
    return paletteNames.get(key)
  }

  const { tag, mark, variable } = COLOUR_READS[property]
  const element = document.createElement(tag)
  element.textContent = 'x'
  let name: unknown
  for (const colour of [`var(--${variable}-${value})`, value]) {
    element.setAttribute('style', `${property}: ${colour}`)
    const json: JSONContent = generateJSON(`<p>${element.outerHTML}</p>`, extensions)
    const text = json.content?.[0]?.content?.[0]
    name = text?.marks?.find(({ type }) => type === mark)?.attrs?.color
    if (name) {
      break
    }
  }

  paletteNames.set(key, name)
  return name
}

const LOOKS_UNSET: Record<ColourProperty, string[]> = {
  color: ['black', 'transparent'],
  'background-color': ['transparent'],
}

const INK = { red: 56, green: 56, blue: 56 }

const GRAY_TEXT = { red: 107, green: 114, blue: 128 }

const PAGE = { red: 255, green: 255, blue: 255 }

const GRAY_HIGHLIGHT = { red: 229, green: 231, blue: 235 }

const TONES: Record<ColourProperty, { gray: Rgb; none: Rgb }> = {
  color: { gray: GRAY_TEXT, none: INK },
  'background-color': { gray: GRAY_HIGHLIGHT, none: PAGE },
}

const SEMICOLON_NAME = /^\s*(?:"[^"]*;[^"]*"|'[^']*;[^']*')\s*$/
const TAILWIND_ALPHA = /\s*\/\s*var\(--tw-[a-z-]*opacity\)\s*\)\s*$/i
const COLUMN_WIDTH = /^(\d+)px$/
const CELL_WIDTH = /^([\d.]+)(px|pt|in)$/
const PIXELS_PER_INCH = 96
const POINTS_PER_INCH = 72
const WHOLE_NAME = /^([a-z]+|var\(--[a-z0-9-]+\))$/i

const OLD_DRIVE_HIGHLIGHTS = [
  ['yellow', '#fef9c3'],
  ['orange', '#ffedd5'],
  ['red', '#fee2e2'],
  ['green', '#dcfce7'],
  ['blue', '#D3E9FC'],
  ['purple', '#f3e8ff'],
  ['pink', '#fce7f3'],
]

function isColour(hex: string, rgb: Rgb) {
  const colour = rgbOf(hex)
  return colour !== null && squaredDistance(colour, rgb) === 0
}

function oldDriveName(property: ColourProperty, rgb: ReturnType<typeof rgbOf>) {
  if (property !== 'background-color' || rgb?.alpha !== 1) {
    return null
  }

  const found = OLD_DRIVE_HIGHLIGHTS.find(([, hex]) => isColour(hex, rgb))
  return found?.[0] ?? null
}

function oldPaletteName(property: ColourProperty, stored: string): string | null {
  if (stored.includes(';')) {
    return null
  }

  const value = stored.replace(TAILWIND_ALPHA, ')')

  const rgb = rgbOf(value)
  if (rgb?.alpha === 0 || LOOKS_UNSET[property].includes(value.trim().toLowerCase())) {
    return ''
  }

  if (!rgb && !WHOLE_NAME.test(value.trim())) {
    return null
  }

  const name = oldDriveName(property, rgb) ?? paletteName(property, value)
  if (typeof name === 'string' && name) {
    return name
  }

  if (!rgb) {
    return null
  }

  const { gray, none } = TONES[property]
  if (squaredDistance(rgb, gray) < squaredDistance(rgb, none)) {
    return 'gray'
  }

  return ''
}

function textColourFormat(color: unknown): Attributes | null {
  if (typeof color !== 'string') {
    return { color }
  }

  if (!color || isDriveInk(color)) {
    return { color: null }
  }

  const name = oldPaletteName('color', color)
  if (name === null) {
    return null
  }

  return { color: name || null }
}

function withoutSemicolonNames(fontFamily: string) {
  const families = fontFamily.match(/(?:[^,"']|"[^"]*"|'[^']*')+/g) ?? []
  if (families.join(',') !== fontFamily || /\\|\/\*/.test(fontFamily)) {
    return fontFamily
  }

  return families
    .filter((family) => !SEMICOLON_NAME.test(family))
    .join(',')
    .trim()
}

function fontFamilyFormat(fontFamily: unknown) {
  if (typeof fontFamily !== 'string') {
    return {}
  }

  const value = withoutSemicolonNames(fontFamily)
  const [before, ...after] = value.split(';')
  if (
    (value === fontFamily && !after.length) ||
    !/^[\p{L}\p{N} \t,._;-]*$/u.test(after.join(';')) ||
    unclosedQuote(value) ||
    /[\n\r\f]/.test(before) ||
    /\\|\/\*/.test(before)
  ) {
    return {}
  }

  const element = document.createElement('span')
  element.style.setProperty('font-family', before)
  const family = element.style.fontFamily.replace(/['"]+/g, '')
  if (!family && before.trim()) {
    return {}
  }

  return { fontFamily: family || null }
}

function highlightName(value: unknown): string | null {
  if (value == null || value === '') {
    return ''
  }

  if (typeof value !== 'string') {
    return null
  }

  return oldPaletteName('background-color', value)
}

function highlightFormat(backgroundColor: unknown, held: unknown): Attributes | null {
  const heldColour = held && typeof held === 'object' && 'color' in held ? held.color : undefined
  const name = highlightName(backgroundColor)
  const heldName = highlightName(heldColour)
  if (name === null || heldName === null || (name && heldName && name !== heldName)) {
    return null
  }

  if (name || heldName) {
    return { namedHighlight: { color: name || heldName } }
  }

  if (heldColour == null) {
    return {}
  }

  return { namedHighlight: null }
}

function paletteFormat({ textStyle, namedHighlight }: Attributes): Attributes | null {
  if (textStyle != null && !isAttributes(textStyle)) return null
  const { color, backgroundColor, ...rest } = textStyle ?? {}
  const colour = textColourFormat(color)
  const highlight = highlightFormat(backgroundColor, namedHighlight)
  if (!colour || !highlight) {
    return null
  }

  const style = { ...rest, ...fontFamilyFormat(rest.fontFamily), ...colour }
  const isUnset = Object.values(style).every((value) => value == null)
  return { ...highlight, textStyle: isUnset ? null : style }
}

function mapTextColours(text: XmlText) {
  let at = 0
  const runs: Run[] = text.toDelta()
  for (const { insert, attributes = {} } of runs) {
    const format = paletteFormat(attributes)
    if (!format) {
      return false
    }

    let length = 1
    if (typeof insert === 'string') {
      length = insert.length
    }

    text.format(at, length, format)
    at += length
  }

  return true
}

function mapPartColours(part: XmlElement) {
  const format = paletteFormat(part.getAttributes())
  if (!format) {
    return false
  }

  for (const [key, value] of Object.entries(format)) {
    if (value == null) {
      part.removeAttribute(key)
    } else {
      // SAFETY: paletteFormat produces structured textStyle/namedHighlight marks. Yjs preserves these attribute objects despite XmlElement's default string generic.
      part.setAttribute(key, value as string)
    }
  }

  return true
}

export function mapOldColours(body: XmlFragment) {
  return [...body.createTreeWalker(() => true)].every((part) => {
    if (part instanceof XmlText) {
      return mapTextColours(part)
    }

    return !(part instanceof XmlElement) || mapPartColours(part)
  })
}

const CELLS = new Set(['tableCell', 'tableHeader'])

const OLD_BORDERS = new Map([
  ['transparent', 'border: 2px solid transparent'],
  ['gray', 'border: 2px solid #999999'],
])

function oldBorderStyle(color: unknown, width: unknown) {
  const isName = color == null || (typeof color === 'string' && OLD_BORDERS.has(color))
  const isWidth = width == null || (typeof width === 'string' && /^\d+(\.\d+)?px$/.test(width))
  if (!isName || !isWidth) {
    return null
  }

  const pieces = []
  if (color != null) {
    pieces.push(typeof color === 'string' ? OLD_BORDERS.get(color) : undefined)
  }

  if (width != null) {
    pieces.push(`border-width: ${width}`)
  }

  return pieces.join('; ')
}

function mapCellBorder(cell: XmlElement) {
  const color: unknown = cell.getAttribute('borderColor')
  const width: unknown = cell.getAttribute('borderWidth')
  if (color == null && width == null) {
    return true
  }

  const style = oldBorderStyle(color, width)
  if (style == null || cell.getAttribute('style') != null) {
    return false
  }

  cell.removeAttribute('borderColor')
  cell.removeAttribute('borderWidth')
  cell.setAttribute('style', style)
  return true
}

function mapCellStyle(cell: XmlElement) {
  if (!mapCellBorder(cell)) {
    return false
  }

  const text: unknown = cell.getAttribute('style')
  if (text == null) {
    return true
  }

  if (typeof text !== 'string' || !isKeptCellStyle(text)) {
    return false
  }

  const element = document.createElement('td')
  element.setAttribute('style', text)
  const hasName = cell.getAttribute('backgroundColor') != null
  if (hasName && element.style.getPropertyValue('background-color')) {
    return false
  }

  if (isImportantBackground(text) && parseCellBackground(element)) {
    return false
  }

  setCellStyle(cell, element)
  return true
}

function setCellStyle(cell: XmlElement, element: HTMLElement) {
  const name = parseCellBackground(element)
  if (name) {
    cell.setAttribute('backgroundColor', name)
  }

  const style = parseCellStyle(element)
  if (style) {
    cell.setAttribute('style', style)
  } else {
    cell.removeAttribute('style')
  }
}

export function mapOldCellStyles(body: XmlFragment) {
  const cells = [
    ...body.createTreeWalker((type) => type instanceof XmlElement && CELLS.has(type.nodeName)),
  ].filter((node) => node instanceof XmlElement)
  return cells.every(mapCellStyle)
}

const SPANS = ['colspan', 'rowspan']

function drawnSpan(value: unknown) {
  const span = Number.parseInt(String(value), 10)
  return span >= 1 ? span : 1
}

export function repairOldCellSpans(body: XmlFragment) {
  const cells = [
    ...body.createTreeWalker((type) => type instanceof XmlElement && CELLS.has(type.nodeName)),
  ].filter((node) => node instanceof XmlElement)
  const cellSpans = cells.flatMap((cell) => SPANS.map((name) => [cell, name] as const))
  let repairedSpans = 0
  for (const [cell, name] of cellSpans) {
    const value: unknown = cell.getAttribute(name)
    if (value !== undefined && drawnSpan(value) !== value) {
      // SAFETY: ProseMirror table spans are positive numeric attributes, which Yjs preserves despite XmlElement's default string attribute generic.
      cell.setAttribute(name, drawnSpan(value) as never)
      repairedSpans += 1
    }
  }

  return repairedSpans
}

function readCellBackground({ style }: HTMLElement) {
  const value = style.getPropertyValue('background')
  const probe = document.createElement('td').style
  probe.setProperty('background-color', value)
  const isOnlyColour = !!probe.getPropertyValue('background-color')
  probe.setProperty('background', value)
  const parts = [...probe]
  const isDefault = parts.every(
    (name) => style.getPropertyValue(name) === probe.getPropertyValue(name),
  )
  if (!isOnlyColour || !isDefault || style.getPropertyPriority('background')) {
    return false
  }

  for (const name of parts.filter((part) => part !== 'background-color')) {
    style.removeProperty(name)
  }

  return true
}

function pixelsPer(unit: string) {
  if (unit === 'pt') {
    return PIXELS_PER_INCH / POINTS_PER_INCH
  }

  return unit === 'in' ? PIXELS_PER_INCH : 1
}

function readCellWidth(cell: HTMLElement) {
  const [, amount, unit] = CELL_WIDTH.exec(cell.style.getPropertyValue('width')) ?? []
  if (
    !unit ||
    cell.style.getPropertyPriority('width') ||
    Number(cell.getAttribute('colspan') ?? 1) !== 1
  ) {
    return false
  }

  const width = String(Math.round(Number(amount) * pixelsPer(unit)))
  if ((cell.getAttribute('colwidth') ?? width) !== width) {
    return false
  }

  cell.setAttribute('colwidth', width)
  cell.style.removeProperty('width')
  return true
}

function columnWidthOf(col: HTMLElement) {
  const [, width] = COLUMN_WIDTH.exec(col.style.getPropertyValue('width')) ?? []
  return width
}

function setColumnWidths(cells: HTMLTableCellElement[], widths: (string | undefined)[]) {
  for (const [index, cell] of cells.entries()) {
    if (widths[index]) {
      cell.setAttribute('colwidth', widths[index])
    }
  }
}

function readColumnWidths(table: HTMLTableElement) {
  const widths = [...table.querySelectorAll<HTMLElement>(':scope > colgroup > col')].map(
    columnWidthOf,
  )
  const rows = [...table.rows].map((row) => [...row.cells])
  const isPlain = rows
    .flat()
    .every((cell) => !cell.hasAttribute('colwidth') && cell.colSpan === 1 && cell.rowSpan === 1)
  if (!isPlain || !widths.some(Boolean) || rows.some((row) => row.length > widths.length)) {
    return false
  }

  for (const cells of rows) {
    setColumnWidths(cells, widths)
  }

  return true
}

export function readHtmlCellStyles(body: HTMLElement) {
  let heights = 0
  let isRead = false
  for (const cell of body.querySelectorAll<HTMLElement>('td, th')) {
    const { style } = cell
    if (style.getPropertyValue('border-image') === 'none') {
      style.removeProperty('border-image')
      isRead = true
    }

    isRead = readCellBackground(cell) || isRead
    isRead = readCellWidth(cell) || isRead
    if (style.getPropertyValue('height')) {
      style.removeProperty('height')
      heights += 1
      isRead = true
    }
  }

  for (const table of body.querySelectorAll('table')) {
    isRead = readColumnWidths(table) || isRead
  }

  return { heights, isRead }
}

export function repairHtmlCellSpans(body: HTMLElement) {
  const cellSpans = [...body.querySelectorAll('td, th')].flatMap((cell) =>
    SPANS.map((name) => [cell, name] as const),
  )
  let repairedSpans = 0
  for (const [cell, name] of cellSpans) {
    const value = cell.getAttribute(name)
    if (value !== null && String(drawnSpan(value)) !== value) {
      cell.setAttribute(name, String(drawnSpan(value)))
      repairedSpans += 1
    }
  }

  return repairedSpans
}

function holdsStyleBreak({ textStyle }: Attributes = {}) {
  return Object.values(textStyle ?? {}).some(
    (value) => typeof value === 'string' && value.includes(';'),
  )
}

export function breaksStyle(body: XmlFragment) {
  return [...body.createTreeWalker(() => true)].some((part) => {
    if (part instanceof XmlText) {
      const runs: Run[] = part.toDelta()
      return runs.some(({ attributes }) => holdsStyleBreak(attributes))
    }

    return part instanceof XmlElement && holdsStyleBreak(part.getAttributes())
  })
}

export function moveSpanHighlights(body: HTMLElement) {
  const spans = [...body.querySelectorAll<HTMLElement>('span')].filter(
    (span) => !['', 'inherit'].includes(span.style.getPropertyValue('background-color')),
  )
  for (const span of spans) {
    const { style } = span
    const mark = body.ownerDocument.createElement('mark')
    const value = style.getPropertyValue('background-color')
    mark.style.setProperty('background-color', value, style.getPropertyPriority('background-color'))
    style.removeProperty('background-color')
    mark.append(...span.childNodes)
    span.append(mark)
  }

  return spans.length > 0
}

function coloursOf(element: HTMLElement, property: ColourProperty) {
  const colours = [element.style.getPropertyValue(property)]
  if (property === 'background-color') {
    colours.push(element.getAttribute('data-color') ?? '')
  }

  return colours.filter((colour) => colour !== '')
}

function isSeeThrough(colour: string) {
  return rgbOf(colour)?.alpha === 0 || colour.trim().toLowerCase() === 'transparent'
}

const CSS_COLOURED: Record<ColourProperty, string> = {
  color: 'blockquote, pre',
  'background-color': 'th, :not(pre) > code, pre',
}

function drawsAsInk(property: ColourProperty, colour: string) {
  return property === 'color' && isDriveInk(colour)
}

function hasColouredParent(element: HTMLElement, property: ColourProperty) {
  if (element.parentElement?.closest(CSS_COLOURED[property])) {
    return true
  }

  let parent = element.parentElement
  while (parent) {
    const colours = coloursOf(parent, property).filter((colour) => !drawsAsInk(property, colour))
    if (colours.some((colour) => colour !== 'inherit')) {
      return true
    }

    parent = parent.parentElement
  }

  return false
}

function colourName(property: ColourProperty, colour: string) {
  if (isSeeThrough(colour)) {
    return ''
  }

  return oldPaletteName(property, colour)
}

function oldColourName(element: HTMLElement, property: ColourProperty) {
  const colours = coloursOf(element, property)
  if (!colours.length) {
    return null
  }

  if (colours.every(isSeeThrough)) {
    return ''
  }

  const names = new Set(colours.map((colour) => colourName(property, colour)))
  const [name] = names
  if (names.size > 1 || name == null || (!name && hasColouredParent(element, property))) {
    return null
  }

  if (name && element.style.getPropertyPriority(property)) {
    return null
  }

  return name
}

function setOldColour(element: HTMLElement, property: ColourProperty, name: string) {
  if (!name) {
    element.style.removeProperty(property)
    return
  }

  const { variable } = COLOUR_READS[property]
  element.style.setProperty(property, `var(--${variable}-${name})`)
}

function isBareMark(mark: HTMLElement) {
  const names = [...mark.style].filter(
    (name) => name !== 'color' || mark.style.getPropertyValue(name) !== 'inherit',
  )
  const attributes = [...mark.attributes].filter(({ name }) => name !== 'style')
  return !names.length && !attributes.length
}

export function readOldTextColours(body: HTMLElement) {
  let isRead = false
  for (const element of body.querySelectorAll<HTMLElement>('[style]')) {
    const color = element.style.getPropertyValue('color')
    const isSkipped = !color || color === 'inherit' || isDriveInk(color)
    if (isSkipped || (element.localName !== 'span' && !isSeeThrough(color))) {
      continue
    }

    const name = oldColourName(element, 'color')
    if (name != null) {
      setOldColour(element, 'color', name)
      isRead = true
    }
  }

  return isRead
}

export function readOldHighlights(body: HTMLElement) {
  let isRead = false
  for (const element of body.querySelectorAll<HTMLElement>('span, mark')) {
    const background = element.style.getPropertyValue('background-color')
    const name = oldColourName(element, 'background-color')
    if (background === 'inherit' || name == null || (name && !background)) {
      continue
    }

    setOldColour(element, 'background-color', name)
    element.removeAttribute('data-color')
    if (element.localName === 'mark' && !name && isBareMark(element)) {
      element.replaceWith(...element.childNodes)
    }

    isRead = true
  }

  return isRead
}

export function dropEmptyFonts(body: HTMLElement) {
  const empty = [...body.querySelectorAll<HTMLElement>('span[style]')].filter(({ style }) => {
    const family = style.getPropertyValue('font-family')
    return family !== '' && !family.replace(/['"]+/g, '')
  })
  for (const { style } of empty) {
    style.removeProperty('font-family')
  }

  return empty.length > 0
}

function unclosedQuote(text: string) {
  if (text.includes('/*')) {
    return null
  }

  let open = -1
  let start = 0
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (char === '\\') {
      at += 1
    } else if (open < 0 && (char === '"' || char === "'")) {
      open = at
    } else if (open >= 0 && (char === text[open] || /[\n\r\f]/.test(char))) {
      open = -1
    } else if (open < 0 && char === ';') {
      start = at + 1
    }
  }

  const rest = text.slice(open + 1)
  if (open < 0 || (rest.trim() && !rest.includes(';'))) {
    return null
  }

  return { open, start }
}

export function dropUnclosedFonts(body: HTMLElement) {
  let isRead = false
  for (const span of body.querySelectorAll<HTMLElement>('span[style]')) {
    const text = span.getAttribute('style')!
    const quote = unclosedQuote(text)
    if (!quote || !/^\s*font-family\s*:/i.test(text.slice(quote.start, quote.open))) {
      continue
    }

    const kept = text.slice(0, quote.start).trim()
    if (kept) {
      span.setAttribute('style', kept)
    } else {
      span.removeAttribute('style')
    }

    isRead = true
  }

  return isRead
}
