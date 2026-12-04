import { Engine } from './engine'
import { Grid, type Place, type TabView } from './grid'
import { heldLines, Layout, waitingCells } from './layout'
import type { TabLines } from './lists'
import { canonical, Objects } from './objects'
import type { CellText } from './refs'
import type { DateOrder, HeldCell, HeldLine, HeldObject, Style } from './steps'

const COPY_SCHEMA = 1
const ENGINE = '0.9.0'
const CHUNK_CELLS = 50_000
const CHUNK_CHARS = 2_000_000
const HISTORY_CELLS = 100_000

type Gap = number
type CopyRow = [row: string, texts: (CellText | Gap)[], styles?: number[]]

interface Chunk {
  v: 1
  rows: CopyRow[]
}

interface TabCopy extends TabLines {
  rowLines?: HeldLine[]
  colLines?: HeldLine[]
  waiting?: HeldCell[]
  objects?: HeldObject[]
  chunks?: [name: string, rows: number][]
}

export interface CopyHead {
  schema: number
  engine: string
  rev: number
  cells: number
  locale: string
  dateOrder?: DateOrder
  names: { name: string; formula: CellText }[]
  styles: (Style | null)[]
  tabs: TabCopy[]
}

export interface SavedCopy {
  head: CopyHead
  chunks: Record<string, Chunk>
}

export class StyleNumbers {
  readonly styles: (Style | null)[] = [null]
  private known = new Map<Style, number>()
  private byText = new Map<string, number>()

  of(style: Style | undefined): number {
    if (!style) return 0
    const known = this.known.get(style)
    if (known !== undefined) return known
    const text = canonical(style)
    const number = this.byText.get(text) ?? this.styles.push(JSON.parse(text)) - 1
    this.byText.set(text, number)
    this.known.set(style, number)
    return number
  }
}

export interface OpenedCopy {
  grid: Grid
  objects: Objects
  layout: Layout
}

interface RowCells {
  place: Pick<Place, 'r' | 'row'>
  cells: [col: number, text: CellText, style: Style | undefined][]
}

function rowsOf(grid: Grid, tab: TabView): RowCells[] {
  const rows = new Map<number, RowCells>()
  const add = (place: Place, text: CellText) => {
    const row = rows.get(place.row) ?? { place, cells: [] }
    rows.set(place.row, row)
    row.cells.push([place.col, text, tab.content.styles.get(place.r, place.c)])
  }
  const { lost, styles: looks } = tab.content
  for (const place of grid.filled(tab)) {
    const text = lost.get(place.r, place.c) ?? grid.text(place)
    if (text !== '') add(place, text)
  }
  for (const [r, c] of looks.entries()) {
    const place = grid.place(tab, r, c)
    if (place && grid.text(place) === '') add(place, '')
  }
  const out = [...rows.values()].sort((a, b) => a.place.row - b.place.row)
  for (const row of out) row.cells.sort((a, b) => a[0] - b[0])
  return out
}

function copyRow({ place, cells }: RowCells, numbers: StyleNumbers): CopyRow {
  const texts: (CellText | Gap)[] = []
  let next = 0
  for (const [col, text] of cells) {
    if (col > next) texts.push(col - next)
    texts.push(typeof text === 'string' ? text : JSON.parse(canonical(text)))
    next = col + 1
  }
  const styles = cells.map(([, , style]) => numbers.of(style))
  return styles.some(Boolean) ? [place.r, texts, styles] : [place.r, texts]
}

function chunksOf(
  tabId: string,
  rows: readonly RowCells[],
  numbers: StyleNumbers,
): [string, Chunk][] {
  const out: [string, Chunk][] = []
  let cells = 0
  let chars = 0
  for (const row of rows) {
    const copy = copyRow(row, numbers)
    const size = JSON.stringify(copy).length
    const last = out.at(-1)
    const full = cells + row.cells.length > CHUNK_CELLS || chars + size > CHUNK_CHARS
    if (last && !full) last[1].rows.push(copy)
    else {
      out.push([`c${tabId}-${out.length}`, { v: 1, rows: [copy] }])
      cells = 0
      chars = 0
    }
    cells += row.cells.length
    chars += size
  }
  return out
}

export function saveCopy(grid: Grid, objects: Objects, rev: number): SavedCopy {
  const numbers = new StyleNumbers()
  const chunks: Record<string, Chunk> = {}
  let cells = 0
  const tabs = grid.lists.all().map((tab): TabCopy => {
    const base: TabLines = {
      id: tab.id,
      name: tab.name,
      alive: tab.alive,
      rows: tab.rows.toJSON(),
      cols: tab.cols.toJSON(),
    }
    const view = grid.view(tab.id)
    if (!view) return base
    const rows = rowsOf(grid, view)
    for (const row of rows) cells += row.cells.filter(([, text]) => text !== '').length
    const made = chunksOf(tab.id, rows, numbers)
    for (const [name, chunk] of made) chunks[name] = chunk
    return {
      ...base,
      rowLines: heldLines(view, 'row'),
      colLines: heldLines(view, 'col'),
      waiting: waitingCells(view.content),
      objects: objects.plain(tab.id),
      chunks: made.map(([name, chunk]) => [name, chunk.rows.length]),
    }
  })
  const head: CopyHead = {
    schema: COPY_SCHEMA,
    engine: ENGINE,
    rev,
    cells,
    locale: 'en',
    names: objects.allNames(),
    styles: numbers.styles,
    tabs,
  }
  if (objects.dateOrder) head.dateOrder = objects.dateOrder
  return { head: JSON.parse(canonical(head)), chunks }
}

export function openHead(head: CopyHead, engine: Engine): OpenedCopy {
  const grid = new Grid(head.tabs, engine)
  const objects = new Objects(grid)
  const layout = new Layout(grid, objects)
  objects.openNames(head.names)
  objects.dateOrder = head.dateOrder ?? null
  for (const tab of head.tabs) {
    const content = grid.view(tab.id)?.content
    if (!content) continue
    layout.setLines(content, 'row', tab.rowLines ?? [])
    layout.setLines(content, 'col', tab.colLines ?? [])
    for (const [r, c, text, style] of tab.waiting ?? []) content.waiting.set(r, c, { text, style })
    objects.restore(tab.id, tab.objects ?? [])
  }
  return { grid, objects, layout }
}

export function openCopy({ head, chunks }: SavedCopy): OpenedCopy {
  const engine = new Engine(null)
  const live = head.tabs.filter((tab) => tab.alive)
  live.forEach((tab, i) => {
    if (i) engine.addSheet(tab.name, null, i)
    else engine.renameSheet(0, tab.name)
  })
  const opened = openHead(head, engine)
  let typed = 0
  for (const tab of live) {
    const view = opened.grid.view(tab.id)
    if (!view) continue
    for (const [name] of tab.chunks ?? [])
      for (const row of chunks[name]?.rows ?? []) {
        typed += openRow(row, head.styles, opened.grid, view)
        if (typed < HISTORY_CELLS) continue
        engine.forgetHistory()
        typed = 0
      }
  }
  engine.forgetHistory()
  return opened
}

function openRow(
  [r, texts, numbers]: CopyRow,
  styles: CopyHead['styles'],
  grid: Grid,
  tab: TabView,
) {
  const row = tab.rows.pos(r)
  let col = 0
  let cells = 0
  for (const text of texts) {
    if (typeof text === 'number') {
      col += text
      continue
    }
    const c = tab.cols.at(col)
    const style = styles[numbers?.[cells] ?? 0] ?? null
    if (c && row >= 0) grid.put({ tab, sheet: tab.sheet, r, c, row, col }, text, style)
    cells++
    col++
  }
  return cells
}
