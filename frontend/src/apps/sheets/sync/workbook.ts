import { dateSerialFromShown } from '../utils/format-number'
import { openCopy, saveCopy, type CopyHead, type OpenedCopy, type SavedCopy } from './copy'
import { GENERAL } from './engine'
import { writeFast } from './fastFile'
import type { Grid, HeldFormula, PivotTable, Place } from './grid'
import { fromRuns, type Axis, type Run } from './ids'
import { heldLines } from './layout'
import type { Lists } from './lists'
import { applyFormat, applySize, ownedFormat, type OwnedFormat } from './looks'
import type { Box, DefinedName, Outcome } from './objects'
import { carry, fromIds, type CellText } from './refs'
import {
  editsOf,
  isLayout,
  sortedRows,
  type CellEdit,
  type Change,
  type DateOrder,
  type FormatStep,
  type HeldLine,
  type HeldObject,
  type Json,
  type ObjectValue,
  type PutStep,
  type Size,
  type SortStep,
  type Step,
  type Style,
  type WriteStep,
} from './steps'

type OldCopy = (rev: number) => SavedCopy

interface WroteCell {
  r: string
  c: string
  status: Outcome | 'dead' | 'stopped'
  was?: CellText
  now?: CellText
  numFmtWas?: string
  numFmtNow?: string
}

interface SortedFormula {
  home: string
  r: string
  c: string
  ids: CellText
  next: CellText
}

export interface TabSize {
  rows: number
  cols: number
}

export interface StepResult {
  status?: Outcome | 'stopped'
  full?: boolean
  cells?: WroteCell[]
  cut?: WroteCell[]
  undo?: Step[]
  rows?: string[]
  moved?: SortedFormula[]
  was?: ObjectValue | CellText | null
  added?: Partial<Record<Axis, Run[]>>
  taken?: Partial<Record<Axis, Run[]>>
  sizes?: { before: ObjectValue; after: ObjectValue }
}

interface CellNow {
  shown: string
  content: string
  isNumber: boolean
  numFmt: string
}

interface TabLooks {
  cells: Iterable<[row: string, col: string, style: Style]>
  rows: HeldLine[]
  cols: HeldLine[]
}

interface Trial {
  results: StepResult[]
  takeBack: () => void
}

export interface StyledPlaces {
  cells: [row: number, col: number][]
  rows: number[]
  cols: number[]
}

export class SharedWorkbook {
  private parts: OpenedCopy
  private savedHead: CopyHead | null = null
  private owned = new Map<Step, FormatStep[]>()

  constructor(
    copy: SavedCopy | OpenedCopy,
    private oldCopy: OldCopy,
  ) {
    this.parts = 'grid' in copy ? copy : openCopy(copy)
  }

  private get grid(): Grid {
    return this.parts.grid
  }

  free(): void {
    this.grid.engine.free()
  }

  get lists(): Lists {
    return this.grid.lists
  }

  evaluate(): void {
    this.grid.evaluate()
  }

  get isCalculated(): boolean {
    return this.grid.engine.isCalculated
  }

  engineBytes(): Uint8Array {
    return this.grid.engine.toBytes()
  }

  rowsUsed(tab: string): number {
    const box = this.typedBox(tab)
    return box ? box[2] + 1 : 0
  }

  typedBox(tab: string): [top: number, left: number, bottom: number, right: number] | null {
    const view = this.grid.view(tab)
    return view ? this.grid.typedBox(view) : null
  }

  *typedCells(tab: string): Generator<{ row: number; col: number; text: string }> {
    const view = this.grid.view(tab)
    for (const place of view ? this.grid.filled(view) : []) {
      const text = this.grid.text(place)
      if (text) yield { row: place.row, col: place.col, text }
    }
  }

  typedWidths(tab: string): Map<number, number> {
    const widths = new Map<number, number>()
    const view = this.grid.view(tab)
    if (!view) return widths
    const byRow = new Map<number, Place[]>()
    for (const place of this.grid.filled(view)) {
      const places = byRow.get(place.row)
      if (places) places.push(place)
      else byRow.set(place.row, [place])
    }
    for (const [row, places] of byRow) {
      const last = places.sort((a, b) => b.col - a.col).find((place) => this.grid.text(place))
      if (last) widths.set(row, last.col + 1)
    }
    return widths
  }

  hasTypedOver(limit: number): boolean {
    let count = 0
    for (const view of this.grid.views())
      for (const place of this.grid.filled(view))
        if (this.grid.text(place) !== '' && ++count > limit) return true
    return false
  }

  shownExtent(tab: string): TabSize {
    const { row, col } = this.parts.objects.extent(tab)
    const view = this.grid.view(tab)
    if (!view) return { rows: row, cols: col }
    const end = this.grid.dataEnd(view)
    return { rows: Math.max(row, end.row), cols: Math.max(col, end.col) }
  }

  savedExtent(tab: string): TabSize {
    const { row, col } = this.parts.objects.extent(tab)
    return { rows: row, cols: col }
  }

  rowSize(tab: string, row: string): Size {
    return this.grid.view(tab)?.content.lines.row.size.get(row) ?? {}
  }

  lineSizes(tab: string, axis: Axis): [string, Size][] {
    const sizes = this.grid.view(tab)?.content.lines[axis].size
    return sizes ? [...sizes] : []
  }

  cellText(tab: string, r: string, c: string): string | null {
    const place = this.grid.at(tab, r, c)
    return place && this.grid.text(place)
  }

  typedText(tab: string, r: string, c: string): string | undefined {
    const place = this.grid.at(tab, r, c)
    return place?.tab.content.typed.get(place.r, place.c)
  }

  cellMeaning(tab: string, r: string, c: string): CellText | null {
    const place = this.grid.at(tab, r, c)
    return place && this.grid.meaning(place)
  }

  shown(tab: string, r: string, c: string): string | null {
    const place = this.grid.at(tab, r, c)
    return place && this.grid.engine.shown(place)
  }

  spills(tab: string, r: string, c: string): boolean {
    const place = this.grid.at(tab, r, c)
    return !!place && this.grid.engine.spills(place)
  }

  cellAt(tab: string, row: number, col: number): CellNow | null {
    const { engine } = this.grid
    const view = this.grid.view(tab)
    if (!view) return null
    const cell = { sheet: view.sheet, row, col }
    const known: Partial<CellNow> = {}
    return {
      get shown() {
        return (known.shown ??= engine.shown(cell))
      },
      get content() {
        return (known.content ??= engine.content(cell))
      },
      get isNumber() {
        return (known.isNumber ??= engine.isNumber(cell))
      },
      get numFmt() {
        return (known.numFmt ??= engine.numFmt(cell))
      },
    }
  }

  looks(tab: string): TabLooks | null {
    const view = this.grid.view(tab)
    if (!view) return null
    const cells = view.content.styles.entries()
    return { cells, rows: heldLines(view, 'row'), cols: heldLines(view, 'col') }
  }

  numFmt(tab: string, r: string, c: string): string {
    const place = this.grid.at(tab, r, c)
    return place ? this.grid.numFmt(place) : GENERAL
  }

  sortValue(tab: string, r: string, c: string): string | number {
    const place = this.grid.at(tab, r, c)
    if (!place) return ''
    const shown = this.grid.engine.shown(place)
    const date = dateSerialFromShown(shown, this.grid.numFmt(place))
    return Number.isNaN(date) ? shown : date
  }

  *filled(tab: string, within?: { axis: Axis; ids: readonly Run[] }): Generator<[string, string]> {
    const { grid } = this
    const view = grid.view(tab)
    if (!view) return
    const lines = within ? fromRuns(within.ids) : [null]
    for (const id of lines) {
      const places = within && id ? grid.filledIn(view, within.axis, id) : grid.filled(view)
      for (const place of places) if (grid.hasText(place)) yield [place.r, place.c]
    }
  }

  formulas(): Iterable<HeldFormula> {
    return this.grid.formulas(() => true)
  }

  names(): (DefinedName & { formula: string })[] {
    return this.parts.objects.definedNames().map((defined) => ({
      ...defined,
      formula: fromIds(defined.refersTo, null, this.lists).slice(1),
    }))
  }

  ownedFormat(step: FormatStep, prop: string, value: Json | undefined): OwnedFormat {
    return ownedFormat(this.grid, step, prop, value)
  }

  styledPlaces(tab: string): StyledPlaces {
    const cells: [row: number, col: number][] = []
    const rows: number[] = []
    const cols: number[] = []
    const view = this.grid.view(tab)
    if (!view) return { cells, rows, cols }
    const { lines, styles } = view.content
    for (const [r, c, style] of styles.entries()) {
      const row = view.rows.pos(r)
      const col = view.cols.pos(c)
      if (row >= 0 && col >= 0 && Object.keys(style).length) cells.push([row, col])
    }
    const lineLooks = (into: number[], line: typeof view.rows, looks: Map<string, Style>) => {
      for (const [id, style] of looks) {
        const pos = line.pos(id)
        if (pos >= 0 && Object.keys(style).length) into.push(pos)
      }
    }
    lineLooks(rows, view.rows, lines.row.style)
    lineLooks(cols, view.cols, lines.col.style)
    return { cells, rows, cols }
  }

  style(tab: string, r: string, c: string): Style {
    const view = this.grid.view(tab)
    if (!view) return {}
    const { lines, styles } = view.content
    return { ...lines.col.style.get(c), ...lines.row.style.get(r), ...styles.get(r, c) }
  }

  get dateOrder(): DateOrder {
    return this.parts.objects.dateOrder ?? 'mdy'
  }

  get savedDateOrder(): DateOrder | null {
    return this.parts.objects.dateOrder
  }

  objects(tab: string): HeldObject[] {
    return this.parts.objects.plain(tab)
  }

  merges(tab: string): Box[] {
    return this.parts.objects.merges(tab).map(({ box }) => box)
  }

  range(tab: string, range: NonNullable<ObjectValue['range']>): Box | null {
    return this.parts.objects.range(tab, range)
  }

  save(rev: number): SavedCopy {
    const copy = saveCopy(this.grid, this.parts.objects, rev)
    this.savedHead = copy.head
    return copy
  }

  saveFast(head: CopyHead, applyVersion: number): Uint8Array {
    if (head !== this.savedHead) throw new Error('The workbook changed since this copy was saved')
    return writeFast(this.grid, head, applyVersion)
  }

  apply({ ops }: Pick<Change, 'ops'>): StepResult[] {
    let incomplete = false
    for (const step of ops) if (step.op === 'format') this.owned.set(step, this.ownedSteps(step))
    try {
      return ops.map((step) => {
        if (incomplete && !isLayout(step)) return { status: 'stopped' }
        const result = this.step(step)
        if (result.full === false || result.status === 'skip') incomplete = true
        return result
      })
    } finally {
      this.owned.clear()
    }
  }

  try(ops: Step[]): Trial {
    const journal: (() => void)[] = []
    const takeBack = () => {
      this.grid.journal = null
      this.grid.takeBackFilled()
      for (const undo of journal.splice(0).reverse()) undo()
    }
    this.grid.journal = journal
    try {
      return { results: this.apply({ ops }), takeBack }
    } catch (error) {
      takeBack()
      throw error
    } finally {
      this.grid.journal = null
    }
  }

  keptAs(
    cells: readonly { sheet: string; r: string; c: string; text: CellText }[],
  ): (CellText | null)[] {
    if (!cells.length) return []
    const wasCalculated = this.isCalculated
    const live = cells.filter(({ sheet, r, c }) => this.grid.at(sheet, r, c))
    const steps = live.map(({ sheet, r, c, text }): Step => ({
      op: 'set',
      sheet,
      cells: [[r, c, text, null, null]],
    }))
    const { results, takeBack } = this.try(steps)
    takeBack()
    if (wasCalculated) this.evaluate()
    const kept = new Map(live.map((cell, i) => [cell, results[i]?.cells?.[0]?.now ?? null]))
    return cells.map((cell) => kept.get(cell) ?? null)
  }

  step(step: Step): StepResult {
    this.savedHead = null
    this.grid.takeBackFilled()
    const { grid, layout, objects } = this.parts
    switch (step.op) {
      case 'set':
      case 'paste':
        return this.write(step)
      case 'format': {
        const owned = this.owned.get(step) ?? this.ownedSteps(step)
        this.owned.delete(step)
        return {
          undo: owned.reduce<Step[]>((undo, one) => [...applyFormat(grid, one), ...undo], []),
        }
      }
      case 'size':
        return { undo: applySize(grid, step) }
      case 'insert':
        layout.insert(step)
        return {}
      case 'delete':
        return { undo: layout.delete(step) }
      case 'move':
        return { undo: layout.move(step) }
      case 'restore':
        if ('axis' in step) layout.restore(step)
        else layout.restoreTab(step)
        return {}
      case 'sort':
        return this.sort(step)
      case 'tab':
        return { undo: layout.tab(step) }
      case 'name':
        return layout.name(step)
      case 'put':
        if (step.sheet === null) return objects.putDateOrder(step)
        return this.put(step)
      case 'load':
        this.load(step.rev)
        return {}
      case 'version':
        return {}
    }
  }

  typeNew(tab: string, cells: readonly CellEdit[]): void {
    this.savedHead = null
    this.grid.takeBackFilled()
    const { grid } = this
    const view = grid.view(tab)
    for (const [r, c, text, numFmt] of cells) {
      const place = view && grid.place(view, r, c)
      if (!place) throw new Error(`The cell ${r},${c} is outside its tab`)
      grid.write(place, text, numFmt === '' ? GENERAL : numFmt)
    }
  }

  private ownedSteps(step: FormatStep): FormatStep[] {
    return step.expect
      ? ownedFormat(this.grid, step, step.expect.prop, step.expect.value).steps
      : [step]
  }

  private put(step: PutStep): StepResult {
    const { grid, objects } = this.parts
    const result = step.type === 'extent' ? objects.putExtent(step) : objects.put(step)
    if (step.type === 'pivot' && result.status === 'write') grid.clearPivot(step.id)
    return result
  }

  private load(rev: number): void {
    const parts = openCopy(this.oldCopy(rev))
    this.free()
    this.parts = parts
  }

  showPivot(id: string, table: PivotTable): void {
    const { grid, objects } = this.parts
    grid.takeBackFilled()
    grid.clearPivot(id)
    const pivot = objects.get(id)
    const box = pivot?.value.range && objects.range(pivot.sheet, pivot.value.range)
    const tab = pivot && grid.view(pivot.sheet)
    if (box && tab) grid.showPivot(tab, id, box[0], box[1], table)
  }

  private write(step: WriteStep): StepResult {
    const cells = editsOf(step).map((edit) => this.writeCell(step.sheet, edit))
    const written = cells.every(({ status }) => status === 'write' || status === 'same')
    const { cut } = step
    const emptied = (cut?.cells ?? []).map(([r, c, text]): WroteCell =>
      written
        ? this.writeCell(cut?.sheet ?? '', [r, c, '', null, text])
        : { r, c, status: 'stopped' },
    )
    const full = written && emptied.every(({ status }) => status !== 'skip' && status !== 'dead')
    return { cells, cut: emptied, full }
  }

  private writeCell(tab: string, [r, c, text, numFmt, before]: CellEdit): WroteCell {
    const { grid } = this
    const place = grid.at(tab, r, c)
    if (!place) return { r, c, status: 'dead' }
    const now = grid.text(place)
    if (before !== null && now !== before)
      return { r, c, status: now === fromIds(text, tab, grid.lists) ? 'same' : 'skip' }
    const was = grid.meaning(place)
    const numFmtWas = grid.numFmt(place)
    grid.write(place, text, numFmt === '' ? GENERAL : numFmt)
    const numFmtNow = grid.numFmt(place)
    return { r, c, status: 'write', was, numFmtWas, numFmtNow, now: grid.meaning(place) }
  }

  private sort(step: SortStep): StepResult {
    const { grid } = this
    const tab = grid.view(step.sheet)
    if (!tab) return { moved: [] }
    const { styles, usedCols } = tab.content
    const cols = step.cols
      ? fromRuns(step.cols)
      : new Set([...usedCols, ...Array.from(styles.entries(), ([, c]) => c)])
    const moves: {
      place: Place
      from: string
      ids: CellText
      next: CellText
      style: Style | null
    }[] = []
    for (const [from, { to }] of sortedRows(step))
      for (const c of cols) {
        const source = grid.place(tab, from, c)
        const place = grid.place(tab, to, c)
        if (!source || !place) continue
        const [, , ids, style] = grid.hold(source)
        const next = carry(ids, tab.id, grid.lists, { rows: place.row - source.row })
        moves.push({ place, from, ids, next, style })
      }
    const wiped = grid.engine.clearAll(moves.map(({ place }) => place))
    moves.forEach(({ place, next, style }, i) =>
      grid.put(place, next, style, wiped[i] ? GENERAL : undefined),
    )
    this.parts.objects.sort(step)
    const moved = moves.flatMap(({ place, from, ids, next }) =>
      typeof ids === 'string' ? [] : [{ home: from, r: place.r, c: place.c, ids, next }],
    )
    return { moved, rows: fromRuns(step.rows) }
  }
}
