import { Line, NEW_TAB, type Axis, type LineRun } from './ids'
import type { Box } from './objects'
import type { CellRange, Step } from './steps'

export interface TabLines {
  id: string
  name: string
  alive: 0 | 1
  rows: LineRun[]
  cols: LineRun[]
}

export interface Tab {
  id: string
  name: string
  alive: 0 | 1
  rows: Line
  cols: Line
}

export class Lists {
  private tabs: Tab[]

  constructor(tabs: readonly TabLines[]) {
    this.tabs = tabs.map((tab) => ({
      id: tab.id,
      name: tab.name,
      alive: tab.alive,
      rows: new Line(tab.rows),
      cols: new Line(tab.cols),
    }))
  }

  clone(): Lists {
    return new Lists(this.toJSON())
  }

  toJSON(): TabLines[] {
    return this.tabs.map(({ id, name, alive, rows, cols }) => ({
      id,
      name,
      alive,
      rows: rows.toJSON(),
      cols: cols.toJSON(),
    }))
  }

  all(): readonly Tab[] {
    return this.tabs
  }

  live(): Tab[] {
    return this.tabs.filter((tab) => tab.alive)
  }

  tab(id: string | null): Tab | undefined {
    return this.tabs.find((tab) => tab.id === id && tab.alive)
  }

  index(id: string): number {
    return this.live().findIndex((tab) => tab.id === id)
  }

  named(name: string): Tab | undefined {
    const wanted = name.toLowerCase()
    return this.tabs.find((tab) => tab.alive && tab.name.toLowerCase() === wanted)
  }

  line(id: string, axis: Axis): Line | undefined {
    const tab = this.tab(id)
    return axis === 'row' ? tab?.rows : tab?.cols
  }

  apply(step: Step): void {
    if (step.op === 'tab') this.applyTab(step)
    else if (step.op === 'restore' && !('axis' in step)) {
      const tab = this.tabs.find((t) => t.id === step.sheet)
      if (!tab) return
      tab.alive = 1
      tab.name = step.name
    } else if ('axis' in step && step.op !== 'size') {
      const line = this.line(step.sheet, step.axis)
      if (step.op === 'insert') line?.insert(step.before, step.ids)
      else if (step.op === 'move') line?.move(step.ids, step.before)
      else line?.mark(step.ids, step.op === 'restore' ? 1 : 0)
    }
  }

  private applyTab(step: Step & { op: 'tab' }): void {
    if (step.do === 'add') {
      const rows = new Line([[0, 1, NEW_TAB.row, 1]])
      const cols = new Line([[0, 1, NEW_TAB.col, 1]])
      this.place({ id: step.sheet, name: step.name, alive: 1, rows, cols }, step.before)
      return
    }
    if (step.do === 'duplicate') {
      const from = this.tabs.find((t) => t.id === step.from)
      if (!from) return
      const [rows, cols] = [from.rows.clone(), from.cols.clone()]
      this.place({ id: step.sheet, name: step.name, alive: 1, rows, cols }, step.before)
      return
    }
    const tab = this.tab(step.sheet)
    if (!tab) return
    if (step.do === 'delete') tab.alive = 0
    else if (step.do === 'rename') tab.name = step.name
    else {
      this.tabs.splice(this.tabs.indexOf(tab), 1)
      this.place(tab, step.before)
    }
  }

  private place(tab: Tab, before: string | null): void {
    const at = before === null ? -1 : this.tabs.findIndex((t) => t.id === before)
    this.tabs.splice(at < 0 ? this.tabs.length : at, 0, tab)
  }
}

export function boxIn({ rows, cols }: Pick<Tab, 'rows' | 'cols'>, range: CellRange): Box | null {
  const span = (line: Line, a: string, b: string): [number, number] | null => {
    const x = line.find(a)
    const y = line.find(b)
    if (!x || !y) return null
    if (x.alive && y.alive && x.slot > y.slot) return [y.slot, x.slot]
    const last = y.alive ? y.slot : y.slot - 1
    return x.slot <= last ? [x.slot, last] : null
  }
  const down = span(rows, range[0], range[2])
  const across = span(cols, range[1], range[3])
  return down && across && [down[0], across[0], down[1], across[1]]
}
