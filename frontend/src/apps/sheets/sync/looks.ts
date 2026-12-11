import { withProp, type Grid, type TabView } from './grid'
import { fromRuns, toRuns, type Axis, type Run } from './ids'
import type { FormatStep, Json, Size, SizeStep, Step, Style } from './steps'

type Value = Json | undefined

const across = (axis: Axis): Axis => (axis === 'row' ? 'col' : 'row')

class Undo {
  private lines: FormatStep[] = []
  private cells = new Map<string, { prop: string; was: Value; columns: Map<string, string[]> }>()

  constructor(private sheet: string) {}

  line(axis: Axis, id: string, prop: string, was: Value): void {
    const runs = toRuns([id])
    this.lines.push(this.step(prop, was, [axis === 'row' ? [runs, null] : [null, runs]]))
  }

  cell(r: string, c: string, prop: string, was: Value): void {
    const key = JSON.stringify([prop, was])
    const group = this.cells.get(key) ?? { prop, was, columns: new Map<string, string[]>() }
    this.cells.set(key, group)
    const column = group.columns.get(c)
    if (column) column.push(r)
    else group.columns.set(c, [r])
  }

  steps(): FormatStep[] {
    const cells = [...this.cells.values()].map(({ prop, was, columns }) => {
      const blocks = new Map<string, { rows: Run[]; cols: string[] }>()
      for (const [c, rowIds] of columns) {
        const rows = toRuns(rowIds)
        const key = JSON.stringify(rows)
        const block = blocks.get(key)
        if (block) block.cols.push(c)
        else blocks.set(key, { rows, cols: [c] })
      }
      const ranges = [...blocks.values()].map(({ rows, cols }): [Run[], Run[]] => [
        rows,
        toRuns(cols),
      ])
      return this.step(prop, was, ranges)
    })
    return [...this.lines, ...cells]
  }

  private step(prop: string, was: Value, ranges: FormatStep['ranges']): FormatStep {
    const base = { op: 'format' as const, sheet: this.sheet, ranges }
    return was === undefined ? { ...base, unset: [prop] } : { ...base, set: { [prop]: was } }
  }
}

function setCell(grid: Grid, tab: TabView, r: string, c: string, prop: string, value: Value): void {
  const { styles } = tab.content
  const was = styles.get(r, c)
  const set = (style: Style | undefined) => {
    if (style && Object.keys(style).length) styles.set(r, c, style)
    else styles.delete(r, c)
  }
  grid.journal?.push(() => set(was))
  set(withProp(was, prop, value))
}

function formatCells(grid: Grid, tab: TabView, undo: Undo, at: Cells, prop: string, value: Value) {
  for (const c of at.cols)
    for (const r of at.rows) {
      undo.cell(r, c, prop, tab.content.styles.get(r, c)?.[prop])
      setCell(grid, tab, r, c, prop, value)
    }
}

interface Cells {
  rows: string[]
  cols: string[]
}

function formatLine(
  grid: Grid,
  tab: TabView,
  undo: Undo,
  axis: Axis,
  id: string,
  prop: string,
  value: Value,
): void {
  const { styles, lines } = tab.content
  const looks = lines[axis].style
  const was = looks.get(id)
  const own = [...styles.inLine(axis, id)].filter(([, , style]) => style[prop] !== undefined)
  undo.line(axis, id, prop, was?.[prop])
  grid.journal?.push(() => (was ? looks.set(id, was) : looks.delete(id)))
  const next = withProp(was, prop, value)
  if (Object.keys(next).length) looks.set(id, next)
  else looks.delete(id)
  for (const [r, c, style] of own) {
    undo.cell(r, c, prop, style[prop])
    setCell(grid, tab, r, c, prop, undefined)
  }
  if (axis === 'row' || value === undefined) return
  const had = new Set(own.map(([r]) => r))
  for (const [r, style] of lines[across(axis)].style) {
    if (style[prop] === undefined) continue
    if (!had.has(r)) undo.cell(r, id, prop, undefined)
    setCell(grid, tab, r, id, prop, value)
  }
}

export function applyFormat(grid: Grid, step: FormatStep): Step[] {
  const tab = grid.view(step.sheet)
  if (!tab) return []
  const changes: [string, Value][] = [
    ...Object.entries(step.set ?? {}),
    ...(step.unset ?? []).map((prop): [string, Value] => [prop, undefined]),
  ]
  let steps: Step[] = []
  for (const [rows, cols] of step.ranges) {
    const undo = new Undo(step.sheet)
    const alive = (axis: Axis, runs: readonly Run[]) => {
      const line = axis === 'row' ? tab.rows : tab.cols
      return fromRuns(runs).filter((id) => line.pos(id) >= 0)
    }
    for (const [prop, value] of changes) {
      if (prop === 'num_fmt') continue
      if (rows && cols) {
        const at = { rows: alive('row', rows), cols: alive('col', cols) }
        formatCells(grid, tab, undo, at, prop, value)
      } else if (rows)
        for (const id of alive('row', rows)) formatLine(grid, tab, undo, 'row', id, prop, value)
      else
        for (const id of alive('col', cols ?? []))
          formatLine(grid, tab, undo, 'col', id, prop, value)
    }
    steps = [...undo.steps(), ...steps]
  }
  return steps
}

export interface OwnedFormat {
  steps: FormatStep[]
  isCut: boolean
}

export function ownedFormat(grid: Grid, step: FormatStep, prop: string, value: Value): OwnedFormat {
  const tab = grid.view(step.sheet)
  if (!tab) return { steps: [step], isCut: false }
  const { styles, lines } = tab.content
  const isOwn = (now: Value) => JSON.stringify(now) === JSON.stringify(value)
  const isCellOwn = (r: string, c: string) =>
    tab.rows.pos(r) < 0 ||
    tab.cols.pos(c) < 0 ||
    isOwn({ ...lines.col.style.get(c), ...lines.row.style.get(r), ...styles.get(r, c) }[prop])
  let isCut = false
  const ranges: FormatStep['ranges'] = []
  const kept: FormatStep[] = []
  for (const [rows, cols] of step.ranges) {
    if (rows && cols) {
      const rowIds = fromRuns(rows)
      const columns = fromRuns(cols).map((c) => ({ c, ids: rowIds.filter((r) => isCellOwn(r, c)) }))
      if (columns.every(({ ids }) => ids.length === rowIds.length)) {
        ranges.push([rows, cols])
        continue
      }
      isCut = true
      for (const { c, ids } of columns) if (ids.length) ranges.push([toRuns(ids), toRuns([c])])
      continue
    }
    const [axis, line] = rows ? (['row', tab.rows] as const) : (['col', tab.cols] as const)
    const all = fromRuns(rows ?? cols ?? [])
    const ids = all.filter((id) => line.pos(id) < 0 || isOwn(lines[axis].style.get(id)?.[prop]))
    isCut ||= ids.length < all.length
    if (!ids.length) continue
    ranges.push(axis === 'row' ? [toRuns(ids), null] : [null, toRuns(ids)])
    for (const id of ids)
      for (const [r, c, style] of styles.inLine(axis, id)) {
        const now = style[prop]
        if (now === undefined || isOwn(now)) continue
        const at: [Run[], Run[]] = [toRuns([r]), toRuns([c])]
        kept.push({ op: 'format', sheet: step.sheet, ranges: [at], set: { [prop]: now } })
      }
  }
  return { steps: ranges.length ? [{ ...step, ranges }, ...kept] : [], isCut }
}

export function applySize(grid: Grid, step: SizeStep): Step[] {
  const tab = grid.view(step.sheet)
  if (!tab) return []
  const sizes = tab.content.lines[step.axis].size
  const groups = new Map<string, { was: SizeStep['set']; ids: string[] }>()
  for (const id of fromRuns(step.ids)) {
    const held = sizes.get(id)
    const was: SizeStep['set'] = {}
    const next: Size = { ...held }
    if (step.set.size !== undefined) {
      was.size = held?.size ?? null
      if (step.set.size === null) delete next.size
      else next.size = step.set.size
    }
    for (const field of ['hidden', 'manual'] as const) {
      const value = step.set[field]
      if (value === undefined) continue
      was[field] = held?.[field] ?? null
      if (value === null) delete next[field]
      else next[field] = value
    }
    grid.journal?.push(() => (held ? sizes.set(id, held) : sizes.delete(id)))
    if (Object.keys(next).length) sizes.set(id, next)
    else sizes.delete(id)
    const key = JSON.stringify(was)
    const group = groups.get(key)
    if (group) group.ids.push(id)
    else groups.set(key, { was, ids: [id] })
  }
  return [...groups.values()].map(({ was, ids }) => ({ ...step, ids: toRuns(ids), set: was }))
}
