import { fromRuns, type Axis, type Run } from './ids'
import type { CellText } from './refs'

export type Json = string | number | boolean | null | Json[] | { [field: string]: Json }
export type Style = Readonly<Record<string, Json>>

export interface Size {
  size?: number
  hidden?: boolean
  manual?: boolean
}

export type CellRange = [row: string, col: string, lastRow: string, lastCol: string]

export type ObjectType =
  | 'chart'
  | 'comment'
  | 'condFormat'
  | 'defaultSize'
  | 'extent'
  | 'filter'
  | 'freeze'
  | 'gridlines'
  | 'lock'
  | 'merge'
  | 'pivot'
  | 'protectedRange'
  | 'slicer'
  | 'tabColor'
  | 'validation'

export interface ObjectValue {
  range?: CellRange
  formula?: CellText
  [field: string]: Json | CellText | undefined
}

export type CellEdit = [
  row: string,
  col: string,
  text: CellText,
  numFmt: string | null,
  before: string | null,
]
export type HeldCell = [row: string, col: string, text: CellText, style: Style | null]
export type HeldLine = [id: string, style: Style | null, size: Size | null]
export type HeldObject = [id: string, type: ObjectType, value: ObjectValue]

interface CellBlock {
  rows: Run[]
  cols: Run[]
  texts: CellText[][]
  fmts?: (string | null)[][]
  before?: (string | null)[][]
}

export type WriteStep = { op: 'set' | 'paste'; sheet: string; clip?: number; cut?: CutSource } & (
  | { cells: CellEdit[] }
  | CellBlock
)

interface CutSource {
  sheet: string
  cells: [row: string, col: string, text: string][]
}

export interface FormatStep {
  op: 'format'
  sheet: string
  ranges: [rows: Run[] | null, cols: Run[] | null][]
  set?: Style
  unset?: string[]
  expect?: { prop: string; value?: Json }
}

export interface SizeStep {
  op: 'size'
  sheet: string
  axis: Axis
  ids: Run[]
  set: { [Field in keyof Size]: Size[Field] | null }
}

export type LineStep = { sheet: string; axis: Axis } & (
  | { op: 'insert'; ids: Run; before: string | null }
  | { op: 'delete'; ids: Run[]; if_empty?: 1 }
  | { op: 'move'; ids: Run[]; before: string | null }
  | {
      op: 'restore'
      ids: Run[]
      cells: HeldCell[]
      lines?: HeldLine[]
      inside?: number
      kept?: number
    }
)

export interface TabContents {
  cells: HeldCell[]
  waiting?: HeldCell[]
  rowLines?: HeldLine[]
  colLines?: HeldLine[]
  objects?: HeldObject[]
}

export type RestoreTabStep = { op: 'restore'; sheet: string; name: string } & TabContents

export interface SortStep {
  op: 'sort'
  sheet: string
  rows: Run[]
  cols: Run[] | null
  order: number[]
}

export type TabStep = { op: 'tab'; sheet: string } & (
  | { do: 'add'; name: string; before: string | null }
  | { do: 'duplicate'; from: string; name: string; before: string | null }
  | { do: 'rename'; name: string; was: string }
  | { do: 'move'; before: string | null }
  | { do: 'delete'; if_empty?: 1 }
)

export interface NameStep {
  op: 'name'
  name: string
  to?: string
  formula: CellText | null
  before: string | null
}

export interface PutStep {
  op: 'put'
  sheet: string
  type: ObjectType
  id: string
  value: ObjectValue | null
  before: ObjectValue | null
  added?: Partial<Record<Axis, Run[]>>
  taken?: Partial<Record<Axis, Run[]>>
}

export type DateOrder = 'dmy' | 'mdy'

interface DateOrderValue {
  order: DateOrder
}

export interface DateOrderStep {
  op: 'put'
  sheet: null
  type: 'dateOrder'
  id: string
  value: DateOrderValue | null
  before: DateOrderValue | null
}

export type Step =
  | WriteStep
  | FormatStep
  | SizeStep
  | LineStep
  | RestoreTabStep
  | SortStep
  | TabStep
  | NameStep
  | PutStep
  | DateOrderStep
  | { op: 'load'; rev: number }
  | { op: 'version'; version: number }

export interface Change {
  v: number
  frame: number
  ops: Step[]
  seen?: number
  undo?: number
}

export const isLayout = (step: Step): boolean =>
  ['insert', 'delete', 'move', 'restore', 'sort', 'load'].includes(step.op) ||
  (step.op === 'tab' && (step.do === 'rename' || step.do === 'delete')) ||
  (step.op === 'name' && step.before !== null && (step.formula === null || step.to != null))

export function editsOf(step: WriteStep): CellEdit[] {
  if ('cells' in step) return step.cells
  const cols = fromRuns(step.cols)
  return fromRuns(step.rows).flatMap((row, i) =>
    cols.map((col, j): CellEdit => [
      row,
      col,
      step.texts[i]?.[j] ?? '',
      step.fmts?.[i]?.[j] ?? null,
      step.before?.[i]?.[j] ?? null,
    ]),
  )
}

export function sortedRows(step: SortStep): Map<string, { to: string; by: number }> {
  const rows = fromRuns(step.rows)
  const out = new Map<string, { to: string; by: number }>()
  step.order.forEach((from, to) => {
    const [source, target] = [rows[from], rows[to]]
    if (from !== to && source !== undefined && target !== undefined)
      out.set(source, { to: target, by: to - from })
  })
  return out
}
