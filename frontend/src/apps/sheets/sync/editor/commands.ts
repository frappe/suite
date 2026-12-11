import type { LineChange } from '../../collab/sheet-sync'
import type { NonBatchCommand } from '../../core/commands'
import type { Lists, Tab } from '../lists'
import type { PageEdit } from './messages'

let newTabs = 0

export function commandEdits(command: NonBatchCommand, lists: Lists): PageEdit[] {
  const at = (name: string) => lists.named(name)
  switch (command.type) {
    case 'setInput':
    case 'setArrayFormula': {
      const { sheet, row, col, input } = command.payload
      return typed(at(sheet), row, col, input)
    }
    case 'clearContents': {
      const { sheet, range } = command.payload
      const tab = at(sheet)
      if (!tab) return []
      const rows = tab.rows.between(range.r1 - 1, range.r2 - 1)
      const cols = tab.cols.between(range.c1 - 1, range.c2 - 1)
      return [{ op: 'clear', sheet: tab.id, rows, cols }]
    }
    case 'setRangeStyle': {
      const { sheet, range, style } = command.payload
      const tab = at(sheet)
      const [row, col] = [tab?.rows.at(range.r1 - 1), tab?.cols.at(range.c1 - 1)]
      const numFmt = style.num_fmt
      if (!tab || !row || !col || typeof numFmt !== 'string') return []
      return [{ op: 'numFmt', sheet: tab.id, row, col, numFmt }]
    }
    case 'addSheet': {
      const { name } = command.payload
      const sheet = `new:${++newTabs}`
      if (!name) return []
      return [{ op: 'tab', do: 'add', sheet, name, before: null, mayRename: true }]
    }
    case 'duplicateSheet': {
      const { sheet: source, name } = command.payload
      const from = at(source)
      const tabs = lists.live()
      const next = tabs[tabs.findIndex((tab) => tab === from) + 1]
      if (!from || !name) return []
      const copy = { sheet: `new:${++newTabs}`, from: from.id, name, before: next?.id ?? null }
      return [{ op: 'tab', do: 'duplicate', ...copy, mayRename: true }]
    }
    case 'renameSheet': {
      const tab = at(command.payload.sheet)
      const { name } = command.payload
      return tab ? [{ op: 'tab', do: 'rename', sheet: tab.id, name }] : []
    }
    case 'deleteSheet': {
      const tab = at(command.payload.sheet)
      return tab ? [{ op: 'tab', do: 'delete', sheet: tab.id }] : []
    }
    case 'moveSheet': {
      const tab = at(command.payload.sheet)
      const others = lists.live().filter((other) => other !== tab)
      const before = others[command.payload.index]?.id ?? null
      return tab ? [{ op: 'tab', do: 'move', sheet: tab.id, before }] : []
    }
    default:
      return []
  }
}

function typed(tab: Tab | undefined, row: number, col: number, text: string): PageEdit[] {
  const [r, c] = [tab?.rows.at(row - 1), tab?.cols.at(col - 1)]
  if (!tab || !r || !c) return []
  return [{ op: 'set', sheet: tab.id, cells: [{ row: r, col: c, text }] }]
}

export const savedNumFmt = (numFmt: string) => (numFmt === 'general' ? '' : numFmt)

export function joined(edits: readonly PageEdit[]): PageEdit[] {
  const out: PageEdit[] = []
  for (const edit of edits) {
    const last = out.at(-1)
    const typed = last?.op === 'set' && 'sheet' in edit && last.sheet === edit.sheet ? last : null
    if (typed && edit.op === 'set') {
      typed.cells.push(...edit.cells)
      continue
    }
    const cell =
      edit.op === 'numFmt' &&
      typed?.cells.findLast(({ row, col }) => row === edit.row && col === edit.col)
    if (cell) cell.numFmt = savedNumFmt(edit.numFmt)
    else out.push(edit)
  }
  return out
}

export function lineEdit(change: LineChange, lists: Lists): PageEdit | null {
  const { type, at, count, delta = 0, like, numberFormats } = change
  const tab = lists.named(change.sheet)
  if (!tab) return null
  const axis = type === 'insertRows' || type === 'deleteRows' || type === 'moveRows' ? 'row' : 'col'
  const [line, across] = axis === 'row' ? [tab.rows, tab.cols] : [tab.cols, tab.rows]
  const place = { sheet: tab.id, axis } as const
  const ids = line.between(at, at + count - 1)
  if (type === 'deleteRows' || type === 'deleteColumns') return { op: 'delete', ...place, ids }
  if (type === 'moveRows' || type === 'moveColumns') {
    const before = line.at(delta > 0 ? at + count + delta : at + delta)
    return { op: 'move', ...place, ids, before }
  }
  const typed = [...(numberFormats ?? [])].flatMap(([pos, format]): [string, string][] => {
    const id = across.at(pos)
    return id ? [[id, format]] : []
  })
  const look = like === undefined ? null : line.at(like)
  return { op: 'addLines', ...place, count, before: line.at(at), like: look, numberFormats: typed }
}
