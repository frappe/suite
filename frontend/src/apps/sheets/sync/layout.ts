import type { TabContent } from './contents'
import { changesWhenShifted, type Span } from './engine'
import type { Grid, HeldFormula, Place, TabView } from './grid'
import { fromRuns, toRuns, type Axis, type Line } from './ids'
import type { Lists } from './lists'
import type { NameResult, Objects, Restored } from './objects'
import {
  fromIds,
  hasDead,
  mentions,
  moveRefs,
  pointTo,
  renameRefs,
  shiftOf,
  tabPrefix,
  toIds,
  type CellText,
  type Shift,
} from './refs'
import type {
  HeldCell,
  HeldLine,
  LineStep,
  NameStep,
  RestoreTabStep,
  Step,
  TabContents,
  TabStep,
} from './steps'

interface Block {
  pos: number
  count: number
}

function blocks(positions: readonly number[]): Block[] {
  const out: Block[] = []
  for (const pos of [...positions].sort((a, b) => a - b)) {
    const last = out.at(-1)
    if (last && last.pos + last.count === pos) last.count++
    else out.push({ pos, count: 1 })
  }
  return out
}

export class Layout {
  constructor(
    private grid: Grid,
    private objects: Objects,
  ) {}

  run(step: Step, act: () => void, affected: Iterable<HeldFormula> = []): void {
    const { grid, objects } = this
    const before = grid.lists.clone()
    const held = [...affected, ...grid.fragile()]
    act()
    grid.lists.apply(step)
    grid.engine.isFillOrderStale = true
    grid.takeBackFilled()
    const shift = step.op === 'move' ? shiftOf(step, before, grid.lists) : null
    const tabsChanged = step.op === 'tab' || (step.op === 'restore' && !('axis' in step))
    const next = (text: CellText, tab: string | null): CellText => {
      if (shift) return moveRefs(text, tab, shift)
      if (step.op === 'name' && step.to != null) return renameRefs(text, step.name, step.to)
      if (!tabsChanged || hasDead(text, tab, grid.lists)) return text
      return toIds(fromIds(text, tab, grid.lists), tab, grid.lists)
    }
    for (const { tab, r, c, ids } of held) {
      const place = grid.at(tab, r, c)
      if (place) grid.refresh(place, next(ids, tab), tabsChanged)
    }
    if ('axis' in step) this.retypeShifted(step.sheet, step.axis, before, shift)
    objects.follow(next, shift)
  }

  private retypeUsersOf(names: readonly string[]): void {
    const uses = (formula: string) => {
      const text = formula.toLowerCase()
      return names.some((name) => text.includes(name.toLowerCase()))
    }
    for (const { tab, r, c, ids } of [...this.grid.formulas(uses)]) {
      const place = this.grid.at(tab, r, c)
      if (place) this.grid.refresh(place, ids, true)
    }
  }

  private retypeShifted(tabId: string, axis: Axis, before: Lists, shift: Shift | null): void {
    const tab = this.grid.view(tabId)
    const line = before.line(tabId, axis)
    if (!tab || !line) return
    const shifted = (place: Place) => {
      const [id, now] = axis === 'row' ? [place.r, place.row] : [place.c, place.col]
      if (!shift) return line.pos(id) !== now
      return now >= Math.min(shift.first, shift.to) && now <= Math.max(shift.last, shift.to)
    }
    for (const [r, c, cell] of [...tab.content.shownByPivot.entries()]) {
      const place = this.grid.place(tab, r, c)
      if (place && shifted(place)) this.grid.showInPivot(place, cell)
    }
    for (const [r, c, text] of [...tab.content.typed.entries()]) {
      if (!changesWhenShifted(text)) continue
      const place = this.grid.place(tab, r, c)
      if (place && shifted(place)) this.grid.put(place, text, tab.content.styles.get(r, c) ?? null)
    }
  }

  insert(step: LineStep & { op: 'insert' }): void {
    const tab = this.grid.view(step.sheet)
    if (!tab) return
    const line = lineOf(tab, step.axis)
    const next = step.before === null ? null : line.find(step.before)
    const at = next ? next.slot : line.length
    const edge = this.edgeOf(tab, step.axis, step.ids[2])
    const isInside = at <= this.objects.extent(tab.id)[step.axis]
    this.run(
      step,
      () => {
        edge.clear()
        this.grid.engine.insertLines(tab.sheet, step.axis, at, step.ids[2])
      },
      edge.anchors,
    )
    if (isInside) this.objects.resize(tab.id, step.axis, step.ids[2])
  }

  private edgeOf(tab: TabView, axis: Axis, count: number) {
    const { engine } = this.grid
    const cells = engine.edgeCells(tab.sheet, axis, count)
    const spilled: Span[] = []
    for (const cell of cells) {
      const anchor = engine.spilledFrom(cell)
      if (anchor) spilled.push(anchor)
    }
    const anchors: HeldFormula[] = []
    for (const [row, col] of spilled) {
      const [r, c] = [tab.rows.at(row), tab.cols.at(col)]
      const place = r && c ? this.grid.place(tab, r, c) : null
      if (place)
        anchors.push({ tab: tab.id, r: place.r, c: place.c, ids: this.grid.meaning(place) })
    }
    const clear = () => {
      for (const [row, col] of spilled) engine.clear({ sheet: tab.sheet, row, col })
      for (const cell of cells) engine.wipe(cell)
    }
    return { anchors, clear }
  }

  delete(step: LineStep & { op: 'delete' }): Step[] {
    const { grid } = this
    const tab = grid.view(step.sheet)
    if (!tab) return []
    const { axis } = step
    const line = lineOf(tab, axis)
    const gone = fromRuns(step.ids).filter((id) => line.pos(id) >= 0)
    const positions = blocks(gone.map((id) => line.pos(id)))
    const end = this.objects.extent(tab.id)[axis]
    const insideIds = gone.filter((id) => line.pos(id) < end)
    const { cells, lines } = this.takeLines(tab, axis, gone)
    const affected = [
      ...grid.formulas((formula) =>
        positions.some(({ pos, count }) => mentions(formula, axis, pos, pos + count - 1)),
      ),
    ]
    this.run(
      step,
      () => {
        for (const { pos, count } of positions.reverse())
          grid.engine.deleteLines(tab.sheet, axis, pos, count)
      },
      affected,
    )
    const kept = this.objects.deleteLines(tab.id, axis, insideIds)
    const ids = toRuns(gone)
    if (!ids.length) return []
    const inside = insideIds.length
    return [{ op: 'restore', sheet: step.sheet, axis, ids, cells, lines, inside, kept }]
  }

  private takeLines(tab: TabView, axis: Axis, ids: readonly string[]) {
    const { grid } = this
    const { content } = tab
    const { style, size } = content.lines[axis]
    const cells: HeldCell[] = []
    const lines: HeldLine[] = []
    for (const id of ids) {
      const seen = new Set<string>()
      for (const place of grid.filledIn(tab, axis, id)) {
        const held = grid.hold(place)
        if (held[2] === '') continue
        cells.push(held)
        seen.add(`${place.r}|${place.c}`)
      }
      for (const [r, c, look] of content.styles.inLine(axis, id))
        if (!seen.has(`${r}|${c}`)) cells.push([r, c, '', look])
      if (style.has(id) || size.has(id))
        lines.push([id, style.get(id) ?? null, size.get(id) ?? null])
    }
    for (const id of ids) content.dropLine(axis, id)
    return { cells, lines }
  }

  restore(step: LineStep & { op: 'restore' }): void {
    const { grid } = this
    const tab = grid.view(step.sheet)
    if (!tab) return
    const dead = lineOf(tab, step.axis).deadOf(step.ids)
    const added = dead.reduce((sum, { count }) => sum + count, 0)
    const end = this.objects.extent(tab.id)[step.axis]
    const edge = this.edgeOf(tab, step.axis, added)
    this.run(
      step,
      () => {
        edge.clear()
        let before = 0
        for (const { slot, count } of dead) {
          grid.engine.insertLines(tab.sheet, step.axis, slot + before, count)
          before += count
        }
      },
      edge.anchors,
    )
    this.objects.restoreLines(tab.id, step.axis, fromRuns(step.ids), step, (restored) =>
      grownBy(restored, dead, end),
    )
    this.setLines(tab.content, step.axis, step.lines ?? [])
    this.fill(step.sheet, step.cells)
  }

  setLines(content: TabContent, axis: Axis, lines: readonly HeldLine[]): void {
    for (const [id, style, size] of lines) {
      if (style) content.lines[axis].style.set(id, style)
      if (size) content.lines[axis].size.set(id, size)
    }
  }

  fill(tabId: string, cells: readonly HeldCell[]): void {
    const tab = this.grid.view(tabId)
    if (!tab) return
    const { waiting } = tab.content
    for (const [r, c, text, style] of cells) {
      const place = this.grid.place(tab, r, c)
      if (place) this.grid.put(place, text, style)
      else waiting.set(r, c, { text, style })
    }
    for (const [r, c, { text, style }] of [...waiting.entries()]) {
      const place = this.grid.place(tab, r, c)
      if (!place) continue
      waiting.delete(r, c)
      this.grid.put(place, text, style)
    }
  }

  move(step: LineStep & { op: 'move' }): Step[] {
    const { grid } = this
    const tab = grid.view(step.sheet)
    if (!tab) return []
    const { axis, sheet, before } = step
    const line = lineOf(tab, axis).clone()
    const ids = fromRuns(step.ids).filter((id) => line.pos(id) >= 0)
    if (!ids.length) return []
    const from = ids.map((id) => line.pos(id))
    const next = line.at(Math.max(...from) + 1)
    const to = before === null ? line.length : (line.find(before)?.slot ?? line.length)
    const [first, last] = [Math.min(to, ...from), Math.max(to, ...from)]
    const affected = [
      ...grid.formulas((text) => text.includes(':') && mentions(text, axis, first, last)),
    ]
    this.run(
      step,
      () => {
        for (let i = 0; i < ids.length;) {
          const pos = line.pos(ids[i] ?? '')
          let count = 1
          while (i + count < ids.length && line.pos(ids[i + count] ?? '') === pos + count) count++
          const dest = before === null ? line.length : (line.find(before)?.slot ?? line.length)
          const by = dest > pos ? dest - count - pos : dest - pos
          if (by) grid.engine.moveLines(tab.sheet, axis, pos, count, by)
          line.move(toRuns(ids.slice(i, i + count)), before)
          i += count
        }
      },
      affected,
    )
    return [{ op: 'move', sheet, axis, ids: toRuns(ids), before: next }]
  }

  name(step: NameStep): NameResult {
    const wanted = step.name.toLowerCase()
    const uses = (text: string) => step.to != null && text.toLowerCase().includes(wanted)
    const affected = [...this.grid.formulas(uses)]
    const result = this.objects.name(step)
    if (result.status !== 'write') return result
    this.grid.takeBackFilled()
    if (step.to != null) this.run(step, () => {}, affected)
    this.retypeUsersOf([step.name, step.to ?? step.name])
    return result
  }

  tab(step: TabStep): Step[] {
    const { grid, objects } = this
    const { engine, lists } = grid
    const after = lists.clone()
    after.apply(step)
    const at = after.index(step.sheet)
    if (step.do === 'add') {
      this.run(step, () => engine.addSheet(step.name, null, at))
      return []
    }
    if (step.do === 'duplicate') {
      const from = grid.view(step.from)
      if (!from) return []
      const fragile = [...grid.fragile()].filter(({ tab }) => tab === step.from)
      this.run(step, () => engine.addSheet(step.name, from.sheet, at))
      const content = from.content.clone()
      for (const [r, c, { pivot, text }] of [...content.shownByPivot.entries()])
        content.shownByPivot.set(r, c, { pivot: `${step.sheet}/${pivot}`, text })
      grid.setContent(step.sheet, content)
      engine.isCalculated = true
      grid.takeBackFilled()
      for (const { r, c, ids } of fragile) {
        const place = grid.at(step.sheet, r, c)
        if (place) grid.refresh(place, pointTo(ids, step.from, step.sheet), true)
      }
      objects.duplicate(step.from, step.sheet)
      return []
    }
    const tab = lists.tab(step.sheet)
    const view = grid.view(step.sheet)
    if (!tab || !view) return []
    const { name } = tab
    if (step.do === 'rename') {
      this.run(step, () => engine.renameSheet(view.sheet, step.name))
      return [{ op: 'tab', do: 'rename', sheet: step.sheet, name, was: step.name }]
    }
    if (step.do === 'move') {
      const next = lists.live()[view.sheet + 1]?.id ?? null
      this.run(step, () => engine.moveSheet(view.sheet, at))
      return [{ op: 'tab', do: 'move', sheet: step.sheet, before: next }]
    }
    const contents = this.contentsOf(view)
    const prefix = tabPrefix(name).toLowerCase()
    grid.setContent(step.sheet, null)
    this.run(step, () => engine.deleteSheet(view.sheet), [
      ...grid.formulas((formula) => formula.toLowerCase().includes(prefix)),
    ])
    objects.dropTab(step.sheet)
    return [{ op: 'restore', sheet: step.sheet, name, ...contents }]
  }

  private contentsOf(tab: TabView): Required<TabContents> {
    const { content } = tab
    const cells: HeldCell[] = []
    const seen = new Set<string>()
    for (const place of this.grid.filled(tab)) {
      const held = this.grid.hold(place)
      if (held[2] === '') continue
      cells.push(held)
      seen.add(`${place.r}|${place.c}`)
    }
    for (const [r, c, style] of content.styles.entries())
      if (!seen.has(`${r}|${c}`) && this.grid.place(tab, r, c)) cells.push([r, c, '', style])
    return {
      cells,
      waiting: waitingCells(content),
      rowLines: heldLines(tab, 'row'),
      colLines: heldLines(tab, 'col'),
      objects: this.objects.on(tab.id),
    }
  }

  restoreTab(step: RestoreTabStep): void {
    const { grid, objects } = this
    const after = grid.lists.clone()
    after.apply(step)
    if (grid.lists.tab(step.sheet) || !after.tab(step.sheet)) return
    this.run(step, () => grid.engine.addSheet(step.name, null, after.index(step.sheet)))
    const content = grid.contentOf(step.sheet)
    this.setLines(content, 'row', step.rowLines ?? [])
    this.setLines(content, 'col', step.colLines ?? [])
    for (const [r, c, text, style] of step.waiting ?? []) content.waiting.set(r, c, { text, style })
    objects.restore(step.sheet, step.objects ?? [])
    this.fill(step.sheet, step.cells)
  }
}

const lineOf = (tab: TabView, axis: Axis): Line => (axis === 'row' ? tab.rows : tab.cols)

function grownBy(
  { inside, kept = 0 }: Restored,
  dead: readonly { slot: number; count: number }[],
  end: number,
): number {
  const realEnd = inside === undefined ? end : Math.max(0, end - kept)
  let [surelyInside, maybeInside] = [0, 0]
  for (const { slot, count } of dead) {
    if (slot < realEnd) surelyInside += count
    if (slot <= realEnd) maybeInside += count
  }
  if (inside === undefined) return maybeInside
  return realEnd - end + Math.min(Math.max(inside, surelyInside), maybeInside)
}

export function waitingCells(content: TabContent): HeldCell[] {
  const cells = [...content.waiting.entries()]
  return cells.map(([r, c, { text, style }]): HeldCell => [r, c, text, style])
}

export function heldLines(tab: TabView, axis: Axis): HeldLine[] {
  const { style, size } = tab.content.lines[axis]
  const line = lineOf(tab, axis)
  return [...new Set([...style.keys(), ...size.keys()])]
    .filter((id) => line.pos(id) >= 0)
    .sort((a, b) => line.pos(a) - line.pos(b))
    .map((id) => [id, style.get(id) ?? null, size.get(id) ?? null])
}
