import type { CellMap, TabContent } from './contents'
import { openHead, StyleNumbers, type CopyHead, type OpenedCopy } from './copy'
import { Engine } from './engine'
import type { Grid, TabView } from './grid'
import { fromRuns, toRuns, type Run } from './ids'
import { canonical } from './objects'
import type { Formula } from './refs'

const FORMAT = 0x53465331
const HEADER_WORDS = 5
const HEADER_BYTES = HEADER_WORDS * 4

type Marked = [col: string, rows: Run[]]
type Column<Value> = [...Marked, values: Value[]]

interface TabLists {
  typed: Column<string>[]
  lost: Column<Formula>[]
  styles: Column<number>[]
  formulas: Marked[]
  watched: Marked[]
  filling: Marked[]
  shownByPivot: Marked[]
  usedCols: string[]
}

interface FastLists {
  styles: StyleNumbers['styles']
  tabs: Record<string, TabLists>
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function checksum(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const words = bytes.length - (bytes.length % 4)
  let sum = bytes.length
  for (let i = 0; i < words; i += 4) sum = Math.imul(sum ^ view.getUint32(i, true), 0x01000193)
  for (let i = words; i < bytes.length; i++) sum = Math.imul(sum ^ view.getUint8(i), 0x01000193)
  return sum >>> 0
}

const headSum = (head: CopyHead) => checksum(encoder.encode(canonical(head)))

const markedIn = (cells: CellMap<unknown>): Marked[] =>
  Array.from(cells.byColumn(), ([col, column]) => [col, toRuns(column.keys())])

const columnsOf = <Value, Saved>(
  cells: CellMap<Value>,
  save: (value: Value) => Saved,
): Column<Saved>[] =>
  Array.from(cells.byColumn(), ([col, column]) => [
    col,
    toRuns(column.keys()),
    Array.from(column.values(), save),
  ])

function listsOf({ content }: TabView, numbers: StyleNumbers): TabLists {
  return {
    typed: columnsOf(content.typed, (text) => text),
    lost: columnsOf(content.lost, (ids) => ids),
    styles: columnsOf(content.styles, (style) => numbers.of(style)),
    formulas: markedIn(content.formulas),
    watched: markedIn(content.watched),
    filling: markedIn(content.filling),
    shownByPivot: markedIn(content.shownByPivot),
    usedCols: [...content.usedCols],
  }
}

export function writeFast(grid: Grid, head: CopyHead, applyVersion: number): Uint8Array {
  const numbers = new StyleNumbers()
  const tabs: FastLists['tabs'] = {}
  for (const view of grid.views()) tabs[view.id] = listsOf(view, numbers)
  const lists: FastLists = { styles: numbers.styles, tabs }
  const text = encoder.encode(JSON.stringify(lists))
  const engine = grid.engine.toBytes()
  const file = new Uint8Array(HEADER_BYTES + text.length + engine.length)
  file.set(text, HEADER_BYTES)
  file.set(engine, HEADER_BYTES + text.length)
  const header = new DataView(file.buffer)
  const words = [FORMAT, applyVersion, headSum(head), text.length]
  words.forEach((word, i) => header.setUint32((i + 1) * 4, word, true))
  header.setUint32(0, checksum(file.subarray(4)), true)
  return file
}

function addLists(content: TabContent, lists: TabLists, styles: FastLists['styles']): void {
  for (const [col, rows, texts] of lists.typed)
    content.typed.addColumn(col, fromRuns(rows), (i) => texts[i])
  for (const [col, rows, ids] of lists.lost)
    content.lost.addColumn(col, fromRuns(rows), (i) => ids[i])
  for (const [col, rows, numbers] of lists.styles)
    content.styles.addColumn(col, fromRuns(rows), (i) => styles[numbers[i] ?? 0] ?? undefined)
  for (const name of ['formulas', 'watched', 'filling'] as const)
    for (const [col, rows] of lists[name]) content[name].addColumn(col, fromRuns(rows), () => true)
  for (const col of lists.usedCols) content.usedCols.add(col)
}

function clearPivots(grid: Grid, tab: TabView, shown: readonly Marked[]): void {
  for (const [col, rows] of shown)
    for (const row of fromRuns(rows)) {
      const place = grid.place(tab, row, col)
      if (place) grid.engine.clear(place)
    }
}

export function openFast(
  head: CopyHead,
  file: Uint8Array | null,
  applyVersion: number,
): OpenedCopy | null {
  if (!file || file.length < HEADER_BYTES) return null
  const header = new DataView(file.buffer, file.byteOffset, HEADER_BYTES)
  const word = (i: number) => header.getUint32(i * 4, true)
  if (word(0) !== checksum(file.subarray(4)) || word(1) !== FORMAT) return null
  if (word(2) !== applyVersion || word(3) !== headSum(head)) return null
  const engineAt = HEADER_BYTES + word(4)
  const lists: FastLists = JSON.parse(decoder.decode(file.subarray(HEADER_BYTES, engineAt)))
  const engine = new Engine(file.subarray(engineAt))
  try {
    const opened = openHead(head, engine)
    for (const view of opened.grid.views()) {
      const own = lists.tabs[view.id]
      if (!own) continue
      addLists(view.content, own, lists.styles)
      clearPivots(opened.grid, view, own.shownByPivot)
    }
    return opened
  } catch (error) {
    engine.free()
    throw error
  }
}
