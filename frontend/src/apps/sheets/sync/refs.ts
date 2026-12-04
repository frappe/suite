import { fromRuns, GRID, type Axis, type Line } from './ids'
import type { Lists } from './lists'
import type { LineStep } from './steps'

type Spot = string | { edge: 1 } | { past: number }

interface End<At> {
  ca: string
  ra: string
  col: At | null
  row: At | null
}

interface TextRef {
  prefix: string
  a: End<number>
  b: End<number> | null
}

interface IdRef {
  tab: string | null
  a: End<Spot>
  b: End<Spot> | null
}

interface GhostRef {
  ghost: TextRef
}

export type Formula = (string | IdRef | GhostRef)[]
export type CellText = string | Formula

const NAME_START = String.raw`(?<![\p{L}\p{N}_.$'!])`
const NAME_END = String.raw`(?![\p{L}\p{N}_.(!])`
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?[0-9]{1,7}`
const COLS = String.raw`\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}`
const ROWS = String.raw`\$?[0-9]{1,7}:\$?[0-9]{1,7}`
const TAB = String.raw`(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!`
const TEXT = String.raw`"(?:[^"]|"")*"`
const TOKEN = new RegExp(
  `${TEXT}|${NAME_START}(${TAB})?(${CELL}:${CELL}|${COLS}|${ROWS}|${CELL})${NAME_END}`,
  'gu',
)
const END = /^(\$?)([A-Za-z]*)(\$?)([0-9]*)$/

export const isFormula = (text: CellText | null | undefined): text is string =>
  typeof text === 'string' && text.startsWith('=')

function colNumber(letters: string): number {
  let n = 0
  for (const letter of letters.toUpperCase()) n = n * 26 + letter.charCodeAt(0) - 64
  return n - 1
}

function colLetters(col: number): string {
  let letters = ''
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  return letters
}

const tabOf = (prefix: string) =>
  prefix.startsWith("'") ? prefix.slice(1, -2).replace(/''/g, "'") : prefix.slice(0, -1)

function looksLikeCell(name: string): boolean {
  const [, letters, digits] = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(name) ?? []
  return letters
    ? colNumber(letters) < GRID.col && Number(digits) <= GRID.row
    : /^R[0-9]+C[0-9]+$/.test(name)
}

export function tabPrefix(name: string): string {
  const plain = /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && !looksLikeCell(name)
  return plain ? `${name}!` : `'${name.replace(/'/g, "''")}'!`
}

function parseEnd(text: string): End<number> {
  const [, first = '', letters = '', second = '', digits = ''] = END.exec(text) ?? []
  if (!letters) return { ca: '', col: null, ra: first || second, row: Number(digits) - 1 }
  return { ca: first, col: colNumber(letters), ra: second, row: digits ? Number(digits) - 1 : null }
}

const fits = (at: number | null, axis: Axis) => at === null || (at >= 0 && at < GRID[axis])
const inGrid = (end: End<number>) => fits(end.col, 'col') && fits(end.row, 'row')

function putInOrder(a: End<number>, b: End<number> | null): void {
  if (!b) return
  if (a.row !== null && b.row !== null && a.row > b.row) {
    ;[a.row, b.row] = [b.row, a.row]
    ;[a.ra, b.ra] = [b.ra, a.ra]
  }
  if (a.col !== null && b.col !== null && a.col > b.col) {
    ;[a.col, b.col] = [b.col, a.col]
    ;[a.ca, b.ca] = [b.ca, a.ca]
  }
}

function parse(text: string): (string | TextRef)[] {
  const out: (string | TextRef)[] = []
  let from = 0
  for (const match of text.matchAll(TOKEN)) {
    const [whole, prefix = '', ref] = match
    if (ref === undefined) continue
    const [first = '', last] = ref.split(':')
    const a = parseEnd(first)
    const b = last === undefined ? null : parseEnd(last)
    if (!inGrid(a) || (b && !inGrid(b))) continue
    putInOrder(a, b)
    if (match.index > from) out.push(text.slice(from, match.index))
    out.push({ prefix, a, b })
    from = match.index + whole.length
  }
  if (from < text.length) out.push(text.slice(from))
  return out
}

const endText = (end: End<number>) =>
  (end.col === null ? '' : end.ca + colLetters(end.col)) +
  (end.row === null ? '' : end.ra + (end.row + 1))
const refText = (ref: TextRef) => ref.prefix + endText(ref.a) + (ref.b ? `:${endText(ref.b)}` : '')

function spotAt(line: Line, pos: number | null, axis: Axis): Spot | null {
  if (pos === null) return null
  if (pos === GRID[axis] - 1) return { edge: 1 }
  return line.at(pos) ?? { past: pos - line.length }
}

interface Found {
  pos: number
  slot: number
}

function placeOf(line: Line, spot: Spot, axis: Axis): Found | null {
  if (typeof spot === 'string') {
    const place = line.find(spot)
    return place && { pos: place.alive ? place.slot : -1, slot: place.slot }
  }
  const last = GRID[axis] - 1
  if ('edge' in spot) return { pos: last, slot: last }
  const slot = line.length + spot.past
  return { pos: Math.min(last, slot), slot }
}

export function toIds(text: string, tabId: string | null, lists: Lists): CellText {
  if (!isFormula(text)) return text
  return parse(text).map((part) => {
    if (typeof part === 'string') return part
    const tab = part.prefix ? lists.named(tabOf(part.prefix)) : lists.tab(tabId)
    if (!tab) return { ghost: part }
    const end = ({ ca, ra, col, row }: End<number>): End<Spot> => ({
      ca,
      ra,
      col: spotAt(tab.cols, col, 'col'),
      row: spotAt(tab.rows, row, 'row'),
    })
    return { tab: part.prefix ? tab.id : null, a: end(part.a), b: part.b && end(part.b) }
  })
}

function span(line: Line, a: Spot | null, b: Spot | null, axis: Axis): [number, number] | null {
  const x = a === null ? null : placeOf(line, a, axis)
  const y = b === null ? null : placeOf(line, b, axis)
  if (!x || !y) return null
  if (x.pos >= 0 && y.pos >= 0) return x.pos <= y.pos ? [x.pos, y.pos] : [y.pos, x.pos]
  const lo = x.pos >= 0 ? x.pos : x.slot
  const hi = y.pos >= 0 ? y.pos : y.slot - 1
  return lo <= hi ? [lo, hi] : null
}

function located(ref: IdRef | GhostRef, tabId: string | null, lists: Lists): TextRef | null {
  if ('ghost' in ref) return ref.ghost
  const tab = lists.tab(ref.tab ?? tabId)
  if (!tab) return null
  const prefix = ref.tab === null ? '' : tabPrefix(tab.name)
  const { a, b } = ref
  const none: [null, null] = [null, null]
  const rows = a.row === null ? none : span(tab.rows, a.row, b ? b.row : a.row, 'row')
  const cols = a.col === null ? none : span(tab.cols, a.col, b ? b.col : a.col, 'col')
  if (!rows || !cols) return null
  const end = ({ ca, ra }: End<Spot>, row: number | null, col: number | null) => ({
    ca,
    ra,
    col,
    row,
  })
  return { prefix, a: end(a, rows[0], cols[0]), b: b && end(b, rows[1], cols[1]) }
}

export function fromIds(text: CellText, tabId: string | null, lists: Lists): string {
  if (typeof text === 'string') return text
  return text
    .map((part) => {
      if (typeof part === 'string') return part
      const ref = located(part, tabId, lists)
      return ref ? refText(ref) : '#REF!'
    })
    .join('')
}

export interface Shift {
  step: LineStep & { op: 'move' }
  moved: ReadonlySet<string>
  first: number
  last: number
  to: number
  line: Line
  after: Line
}

export function shiftOf(
  step: LineStep & { op: 'move' },
  before: Lists,
  after: Lists,
): Shift | null {
  const [from, now] = [before.line(step.sheet, step.axis), after.line(step.sheet, step.axis)]
  if (!from || !now) return null
  const moved = new Set(fromRuns(step.ids).filter((id) => from.pos(id) >= 0))
  let [first, last] = [Infinity, -1]
  for (const id of moved) {
    first = Math.min(first, from.pos(id))
    last = Math.max(last, from.pos(id))
  }
  const to = step.before === null ? from.length : (from.find(step.before)?.slot ?? from.length)
  return { step, moved, first, last, to, line: from, after: now }
}

export function movedRange<S extends Spot | null>(
  shift: Shift,
  a: S,
  b: S,
): [S | string, S | string] {
  const { line, after, moved, first, last, to } = shift
  if (typeof a !== 'string' || typeof b !== 'string') return [a, b]
  const x = line.find(a)
  const y = line.find(b)
  if (!x || !y) return [a, b]
  if (x.alive && y.alive && x.slot > y.slot) return movedRange(shift, b, a)
  const lo = x.slot
  const hi = y.alive ? y.slot : y.slot - 1
  if (lo > hi) return [a, b]
  let start: string | null
  let end: string | null
  const inside = first >= lo && last <= hi && to >= lo && to <= hi + 1
  if (inside && moved.size < hi - lo + 1) {
    start = after.at(lo)
    end = after.at(hi)
  } else {
    let l = lo
    let h = hi
    while (l <= h && moved.has(line.at(l) ?? '')) l++
    while (h >= l && moved.has(line.at(h) ?? '')) h--
    start = line.at(l > h ? lo : l)
    end = line.at(l > h ? hi : h)
    if (l > h) return [start ?? a, end ?? b]
  }
  const slotNow = (id: string | null) => (id === null ? -1 : (after.find(id)?.slot ?? -1))
  return [
    !x.alive && slotNow(start) >= slotNow(a) ? a : (start ?? a),
    !y.alive && slotNow(end) < slotNow(b) ? b : (end ?? b),
  ]
}

export function moveRefs(text: CellText, tabId: string | null, shift: Shift): CellText {
  if (typeof text === 'string') return text
  const { axis, sheet } = shift.step
  return text.map((part) => {
    if (typeof part === 'string' || 'ghost' in part || !part.b) return part
    if ((part.tab ?? tabId) !== sheet) return part
    const [x, y] = movedRange<Spot | null>(shift, part.a[axis], part.b[axis])
    return { ...part, a: { ...part.a, [axis]: x }, b: { ...part.b, [axis]: y } }
  })
}

export function renameRefs(text: CellText, from: string, to: string): CellText {
  const name = new RegExp(String.raw`(${TEXT})|(?<![\p{L}\p{N}_.!'])${from}${NAME_END}`, 'giu')
  const swap = (part: string) => part.replace(name, (_, quoted?: string) => quoted ?? to)
  if (typeof text === 'string') return isFormula(text) ? swap(text) : text
  return text.map((part) => (typeof part === 'string' ? swap(part) : part))
}

export function hasDead(text: CellText, tabId: string | null, lists: Lists): boolean {
  if (typeof text === 'string') return false
  return text.some((part) => {
    if (typeof part === 'string' || 'ghost' in part) return false
    const tab = lists.tab(part.tab ?? tabId)
    if (!tab) return true
    const dead = (line: Line, spot: Spot | null) => typeof spot === 'string' && line.pos(spot) < 0
    return [part.a, part.b].some(
      (end) => end && (dead(tab.rows, end.row) || dead(tab.cols, end.col)),
    )
  })
}

function carried(ref: TextRef, rows: number, cols: number): string {
  const end = (e: End<number>): End<number> => ({
    ...e,
    col: e.col === null || e.ca ? e.col : e.col + cols,
    row: e.row === null || e.ra ? e.row : e.row + rows,
  })
  const [a, b] = [end(ref.a), ref.b && end(ref.b)]
  putInOrder(a, b)
  return inGrid(a) && (!b || inGrid(b)) ? refText({ prefix: ref.prefix, a, b }) : '#REF!'
}

export function carry(
  text: CellText,
  tabId: string,
  lists: Lists,
  { rows = 0, cols = 0, to = tabId }: { rows?: number; cols?: number; to?: string },
): CellText {
  if (typeof text === 'string' || (!rows && !cols && to === tabId)) return text
  return text.map((part) => {
    if (typeof part === 'string') return part
    const ref = located(part, tabId, lists)
    if (!ref) return to === tabId || 'ghost' in part || part.tab ? part : { ...part, tab: tabId }
    const again = toIds(`=${carried(ref, rows, cols)}`, to, lists)
    const next = typeof again === 'string' ? undefined : again[1]
    if (next === undefined || typeof next === 'string') return '#REF!'
    return 'ghost' in next || 'ghost' in part ? next : { ...next, tab: part.tab }
  })
}

export function pointTo(text: CellText, from: string, to: string): CellText {
  if (typeof text === 'string') return text
  return text.map((part) =>
    typeof part !== 'string' && 'tab' in part && part.tab === from ? { ...part, tab: to } : part,
  )
}

export function mentions(formula: string, axis: Axis, first: number, last: number): boolean {
  const names = axis === 'row' ? /[0-9]+/g : /[A-Za-z]+/g
  for (const [name] of formula.matchAll(names)) {
    const at = axis === 'row' ? Number(name) - 1 : colNumber(name)
    if (at >= first && at <= last) return true
  }
  return false
}
