import type { CellMap, TabContent } from './contents'
import { openHead, StyleNumbers, type CopyHead, type OpenedCopy } from './copy'
import { Engine } from './engine'
import type { Grid } from './grid'
import { fromRuns, toRuns, type Run } from './ids'
import { canonical } from './objects'
import type { Formula } from './refs'

const FORMAT = 0x53465331
const HEADER_WORDS = 5

type Column<Value> = [col: string, rows: Run[], values: Value[]]
type Marked = [col: string, rows: Run[]]
type Styled = [col: string, style: number, rows: Run[]]

interface TabFile {
  typed: Column<string>[]
  lost: Column<Formula>[]
  formulas: Marked[]
  watched: Marked[]
  styles: Styled[]
  usedCols: string[]
}

type FastLists = Record<string, TabFile>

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

const columnsOf = <Value>(cells: CellMap<Value>): Column<Value>[] =>
  Array.from(cells.byColumn(), ([col, column]) => [
    col,
    toRuns(column.keys()),
    [...column.values()],
  ])

const markedIn = (cells: CellMap<true>): Marked[] =>
  Array.from(cells.byColumn(), ([col, column]) => [col, toRuns(column.keys())])

function stylesOf(content: TabContent, numbers: StyleNumbers): Styled[] {
  return Array.from(content.styles.byColumn()).flatMap(([col, column]) => {
    const rows = new Map<number, string[]>()
    for (const [row, style] of column) {
      const number = numbers.of(style)
      const same = rows.get(number)
      if (same) same.push(row)
      else rows.set(number, [row])
    }
    return Array.from(rows, ([number, ids]): Styled => [col, number, toRuns(ids)])
  })
}

export function writeFast(grid: Grid, head: CopyHead, applyVersion: number): Uint8Array {
  const numbers = new StyleNumbers(head.styles)
  const lists: FastLists = {}
  for (const { id, content } of grid.views())
    lists[id] = {
      typed: columnsOf(content.typed),
      lost: columnsOf(content.lost),
      formulas: markedIn(content.formulas),
      watched: markedIn(content.watched),
      styles: stylesOf(content, numbers),
      usedCols: [...content.usedCols],
    }
  const text = encoder.encode(JSON.stringify(lists))
  const engine = grid.withoutPivots(() => grid.engine.toBytes())
  const start = HEADER_WORDS * 4
  const file = new Uint8Array(start + text.length + engine.length)
  file.set(text, start)
  file.set(engine, start + text.length)
  const header = new DataView(file.buffer)
  const words = [FORMAT, applyVersion, headSum(head), text.length, checksum(file.subarray(start))]
  words.forEach((word, i) => header.setUint32(i * 4, word, true))
  return file
}

function addLists(content: TabContent, file: TabFile, head: CopyHead): void {
  const { typed, lost, formulas, watched, styles, usedCols } = content
  for (const [col, rows, texts] of file.typed) typed.addColumn(col, fromRuns(rows), (i) => texts[i])
  for (const [col, rows, ids] of file.lost) lost.addColumn(col, fromRuns(rows), (i) => ids[i])
  for (const [col, rows] of file.formulas) formulas.addColumn(col, fromRuns(rows), () => true)
  for (const [col, rows] of file.watched) watched.addColumn(col, fromRuns(rows), () => true)
  for (const [col, number, rows] of file.styles) {
    const style = head.styles[number] ?? undefined
    styles.addColumn(col, fromRuns(rows), () => style)
  }
  for (const col of file.usedCols) usedCols.add(col)
}

export function openFast(
  head: CopyHead,
  file: Uint8Array | null,
  applyVersion: number,
): OpenedCopy | null {
  const start = HEADER_WORDS * 4
  if (!file || file.length < start) return null
  const header = new DataView(file.buffer, file.byteOffset, start)
  const [format, version, forHead, length = 0, sum] = Array.from({ length: HEADER_WORDS }, (_, i) =>
    header.getUint32(i * 4, true),
  )
  const content = file.subarray(start)
  if (format !== FORMAT || version !== applyVersion || sum !== checksum(content)) return null
  if (forHead !== headSum(head)) return null
  const lists: FastLists = JSON.parse(decoder.decode(content.subarray(0, length)))
  const opened = openHead(head, new Engine(content.subarray(length)))
  for (const { id, content: tab } of opened.grid.views()) {
    const own = lists[id]
    if (own) addLists(tab, own, head)
  }
  return opened
}
