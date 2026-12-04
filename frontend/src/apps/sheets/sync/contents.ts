import type { Axis } from './ids'
import type { CellText, Formula } from './refs'
import type { Size, Style } from './steps'

export class CellMap<Value> {
  private columns = new Map<string, Map<string, Value>>()

  get(row: string, col: string): Value | undefined {
    return this.columns.get(col)?.get(row)
  }

  has(row: string, col: string): boolean {
    return this.columns.get(col)?.has(row) ?? false
  }

  set(row: string, col: string, value: Value): void {
    const column = this.columns.get(col)
    if (column) column.set(row, value)
    else this.columns.set(col, new Map([[row, value]]))
  }

  delete(row: string, col: string): void {
    const column = this.columns.get(col)
    if (column?.delete(row) && !column.size) this.columns.delete(col)
  }

  byColumn(): ReadonlyMap<string, ReadonlyMap<string, Value>> {
    return this.columns
  }

  addColumn(col: string, rows: readonly string[], valueAt: (i: number) => Value | undefined): void {
    const column = this.columns.get(col) ?? new Map<string, Value>()
    this.columns.set(col, column)
    rows.forEach((row, i) => {
      const value = valueAt(i)
      if (value !== undefined) column.set(row, value)
    })
  }

  *entries(): Generator<[row: string, col: string, value: Value]> {
    for (const [col, column] of this.columns)
      for (const [row, value] of column) yield [row, col, value]
  }

  *inLine(axis: Axis, id: string): Generator<[row: string, col: string, value: Value]> {
    if (axis === 'col') {
      for (const [row, value] of this.columns.get(id) ?? []) yield [row, id, value]
      return
    }
    for (const [col, column] of this.columns) {
      const value = column.get(id)
      if (value !== undefined) yield [id, col, value]
    }
  }

  dropLine(axis: Axis, id: string): void {
    if (axis === 'col') this.columns.delete(id)
    else for (const col of [...this.columns.keys()]) this.delete(id, col)
  }

  clone(): CellMap<Value> {
    const copy = new CellMap<Value>()
    for (const [col, column] of this.columns) copy.columns.set(col, new Map(column))
    return copy
  }
}

export interface Waiting {
  text: CellText
  style: Style | null
}

export interface PivotCell {
  pivot: string
  text: string
}

interface LineLook {
  style: Map<string, Style>
  size: Map<string, Size>
}

export class TabContent {
  typed = new CellMap<string>()
  lost = new CellMap<Formula>()
  styles = new CellMap<Style>()
  waiting = new CellMap<Waiting>()
  formulas = new CellMap<true>()
  watched = new CellMap<true>()
  spilling = new CellMap<true>()
  shownByPivot = new CellMap<PivotCell>()
  usedCols = new Set<string>()
  lines: Record<Axis, LineLook> = {
    row: { style: new Map(), size: new Map() },
    col: { style: new Map(), size: new Map() },
  }

  clone(): TabContent {
    const copy = new TabContent()
    copy.typed = this.typed.clone()
    copy.lost = this.lost.clone()
    copy.styles = this.styles.clone()
    copy.waiting = this.waiting.clone()
    copy.formulas = this.formulas.clone()
    copy.watched = this.watched.clone()
    copy.spilling = this.spilling.clone()
    copy.shownByPivot = this.shownByPivot.clone()
    copy.usedCols = new Set(this.usedCols)
    for (const axis of ['row', 'col'] as const) {
      copy.lines[axis].style = new Map(this.lines[axis].style)
      copy.lines[axis].size = new Map(this.lines[axis].size)
    }
    return copy
  }

  dropLine(axis: Axis, id: string): void {
    const { typed, lost, styles, formulas, watched, spilling, shownByPivot } = this
    for (const map of [typed, lost, styles, formulas, watched, spilling, shownByPivot])
      map.dropLine(axis, id)
    this.lines[axis].style.delete(id)
    this.lines[axis].size.delete(id)
  }
}
