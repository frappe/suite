import { isDateFormat } from '../../core/date-diff'
import { createWorkbook, numberFromShown, type FoundCell, type Workbook } from '../../core/workbook'
import { exactInput } from '../../engine/typed-formats'
import { displayNumber } from '../../utils/format-number'
import type { Lists, Tab } from '../lists'
import { isFormula } from '../refs'
import type { SharedWorkbook } from '../workbook'
import type { Place, UsedCells } from './usedCells'

const NUMBER_START = /^[-+.]?\d/

type CellNow = NonNullable<ReturnType<SharedWorkbook['cellAt']>>

export interface ReadSource {
  workbook: SharedWorkbook
  lists: Lists
  version: number
  used: UsedCells
  pivotCells(tab: string): Iterable<Place>
}

export function readsOf(source: () => ReadSource): Workbook {
  let lastTab: { name: string; version: number; tab: Tab | undefined } | null = null
  let lastCell: { key: string; cell: CellNow | null } | null = null

  function tabOf(name: string): Tab | undefined {
    const { version, lists, workbook } = source()
    if (lastTab?.name !== name || lastTab.version !== version) {
      const id = lists.named(name)?.id
      lastTab = { name, version, tab: id === undefined ? undefined : workbook.lists.tab(id) }
    }
    return lastTab.tab
  }

  function cellIn(tab: Tab, row: number, col: number): CellNow | null {
    const { workbook, version } = source()
    const key = `${tab.id}|${row}|${col}|${version}`
    if (lastCell?.key !== key) lastCell = { key, cell: workbook.cellAt(tab.id, row, col) }
    return lastCell.cell
  }

  function cellAt(name: string, row: number, col: number): CellNow | null {
    const tab = tabOf(name)
    return tab ? cellIn(tab, row - 1, col - 1) : null
  }

  function inputAt(tab: Tab, row: number, col: number): string {
    const content = cellIn(tab, row, col)?.content ?? ''
    if (content.length < 15 && !isFormula(content)) {
      if (!NUMBER_START.test(content)) return content
      const [r, c] = [tab.rows.at(row), tab.cols.at(col)]
      const typed = r && c ? source().workbook.typedText(tab.id, r, c) : undefined
      return typed === undefined ? content : exactInput(content, typed)
    }
    const [r, c] = [tab.rows.at(row), tab.cols.at(col)]
    const text = r && c ? source().workbook.cellText(tab.id, r, c) : null
    return text && isFormula(text) ? text : exactInput(content, text ?? undefined)
  }

  function filled(tab: Tab): readonly Place[] {
    const { workbook, used, pivotCells } = source()
    const typed = used.in(workbook, tab)
    const shown = [...pivotCells(tab.id)]
    return shown.length ? [...typed, ...shown].sort((a, b) => a[0] - b[0] || a[1] - b[1]) : typed
  }

  function eachFilled(
    name: string,
    [r1, c1, r2, c2]: [number, number, number, number],
    visit: (cell: NonNullable<ReturnType<typeof cellAt>>) => void,
  ): void {
    const tab = tabOf(name)
    if (!tab) return
    const { workbook, used, pivotCells } = source()
    const typed = used.inColumns(workbook, tab, tab.cols.between(c1 - 1, c2 - 1))
    for (const [row, col] of [...typed, ...pivotCells(tab.id)]) {
      if (row < r1 - 1 || row > r2 - 1 || col < c1 - 1 || col > c2 - 1) continue
      const cell = source().workbook.cellAt(tab.id, row, col)
      if (cell) visit(cell)
    }
  }

  function found(
    name: string,
    isWanted: (input: string) => boolean,
    limit: number,
    shown: (input: string) => string = (input) => input,
  ): FoundCell[] {
    const tab = tabOf(name)
    const out: FoundCell[] = []
    for (const [row, col] of tab ? filled(tab) : []) {
      const input = tab ? shown(inputAt(tab, row, col)) : ''
      if (isWanted(input)) out.push({ row: row + 1, col: col + 1, input })
      if (out.length >= limit) break
    }
    return out
  }

  const version = () => ({ version: source().version })
  return {
    apply: version,
    undo: version,
    redo: version,
    canUndo: () => false,
    canRedo: () => false,
    getDisplayValue: (name, row, col) => cellAt(name, row, col)?.shown ?? '',
    getInput(name, row, col) {
      const tab = tabOf(name)
      return tab ? inputAt(tab, row - 1, col - 1) : ''
    },
    getStyle(name, row, col) {
      const style = plainStyle()
      const numFmt = cellAt(name, row, col)?.numFmt ?? 'general'
      return { ...style, style: { ...style.style, num_fmt: numFmt } }
    },
    isNumber: (name, row, col) => !!cellAt(name, row, col)?.isNumber,
    getSheets: () =>
      source()
        .lists.live()
        .map(({ name }) => name),
    getFrozen: () => ({ rows: 0, cols: 0 }),
    getColumnWidth: () => 0,
    getRowHeight: () => 0,
    findInputs(name, query, limit, shown) {
      const wanted = query.toLowerCase()
      return wanted
        ? found(name, (input) => input.toLowerCase().includes(wanted), limit, shown)
        : []
    },
    formulaCells(name) {
      const tab = tabOf(name)
      const out: FoundCell[] = []
      for (const { tab: id, r, c } of source().workbook.formulas()) {
        if (!tab || id !== tab.id) continue
        const [row, col] = [tab.rows.pos(r), tab.cols.pos(c)]
        out.push({ row: row + 1, col: col + 1, input: inputAt(tab, row, col) })
      }
      return out
    },
    usedCells(name) {
      const tab = tabOf(name)
      const out: number[] = []
      for (const [row, col] of tab ? filled(tab) : []) out.push(row + 1, col + 1)
      return out
    },
    usedAndFormulaCells(name) {
      const tab = tabOf(name)
      const cells: number[] = []
      const formulas: number[] = []
      if (!tab) return { cells, formulas }
      for (const [row, col] of filled(tab)) cells.push(row + 1, col + 1)
      for (const { tab: id, r, c } of source().workbook.formulas())
        if (id === tab.id) formulas.push(tab.rows.pos(r) + 1, tab.cols.pos(c) + 1)
      return { cells, formulas }
    },
    rangeStats(name, ...box) {
      const stats = { count: 0, numCount: 0, sum: 0 }
      eachFilled(name, box, ({ shown, isNumber, numFmt }) => {
        stats.count++
        const isDate = /\d[-/]\d|[A-Za-z]{3}/.test(shown) && isDateFormat(numFmt)
        const value = isNumber && !isDate ? numberFromShown(shown) : NaN
        if (!Number.isFinite(value)) return
        stats.numCount++
        stats.sum += value
      })
      return stats
    },
    numberSpan(name, ...box) {
      const span = { min: 0, max: 0, count: 0 }
      eachFilled(name, box, ({ shown }) => {
        const value = displayNumber(shown)
        if (isNaN(value)) return
        span.min = span.count ? Math.min(span.min, value) : value
        span.max = span.count ? Math.max(span.max, value) : value
        span.count++
      })
      return span
    },
    toBytes() {
      const book = createWorkbook()
      const command = { id: 'copy', actor: 'copy', ts: 0 }
      const [first] = book.getSheets()
      for (const [i, { name }] of source().lists.live().entries()) {
        const payload = i ? { name } : { sheet: first, name }
        book.apply({ ...command, type: i ? 'addSheet' : 'renameSheet', payload })
        for (const cell of found(name, Boolean, Infinity))
          book.apply({ ...command, type: 'setInput', payload: { sheet: name, ...cell } })
      }
      return book.toBytes()
    },
    getVersion: () => source().version,
  }
}

let plain: ReturnType<Workbook['getStyle']> | null = null
const plainStyle = () => (plain ??= createWorkbook().getStyle('Sheet1', 1, 1))
