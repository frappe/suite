import { TabContent, type PivotCell } from './contents'
import { GENERAL, isPlain, losesDigits, type Cell, type Engine } from './engine'
import type { Axis, Line } from './ids'
import { Lists, type TabLines } from './lists'
import { fromIds, hasDead, isFormula, toIds, type CellText } from './refs'
import type { HeldCell, Style } from './steps'

export interface TabView {
  id: string
  sheet: number
  rows: Line
  cols: Line
  content: TabContent
}

export interface Place extends Cell {
  tab: TabView
  r: string
  c: string
}

export type PivotTable = readonly (readonly (string | number)[])[]

export interface HeldFormula {
  tab: string
  r: string
  c: string
  ids: CellText
}

const REACHES_EDGE = /1048576|XFD/i

const numFmtOf = (style: Style | null | undefined): string => {
  const numFmt = style?.num_fmt
  return typeof numFmt === 'string' ? numFmt : GENERAL
}

export function withProp(style: Style | undefined, prop: string, value: Style[string] | undefined) {
  const { [prop]: _, ...rest } = style ?? {}
  return value === undefined ? rest : { ...rest, [prop]: value }
}

export class Grid {
  readonly lists: Lists
  journal: (() => void)[] | null = null
  private contents = new Map<string, TabContent>()

  constructor(
    tabs: readonly TabLines[],
    readonly engine: Engine,
  ) {
    this.lists = new Lists(tabs)
  }

  view(id: string): TabView | null {
    const tab = this.lists.tab(id)
    if (!tab) return null
    const sheet = this.lists.index(id)
    return { id, sheet, rows: tab.rows, cols: tab.cols, content: this.contentOf(id) }
  }

  views(): TabView[] {
    return this.lists.live().flatMap((tab) => this.view(tab.id) ?? [])
  }

  contentOf(id: string): TabContent {
    const held = this.contents.get(id)
    if (held) return held
    const made = new TabContent()
    this.contents.set(id, made)
    return made
  }

  setContent(id: string, content: TabContent | null): void {
    if (content) this.contents.set(id, content)
    else this.contents.delete(id)
  }

  place(tab: TabView, r: string, c: string): Place | null {
    const row = tab.rows.pos(r)
    const col = tab.cols.pos(c)
    return row < 0 || col < 0 ? null : { tab, sheet: tab.sheet, r, c, row, col }
  }

  at(tabId: string, r: string, c: string): Place | null {
    const tab = this.view(tabId)
    return tab && this.place(tab, r, c)
  }

  text(place: Place): string {
    const { content } = place.tab
    const typed = content.typed.get(place.r, place.c)
    if (typed !== undefined) return typed
    if (content.shownByPivot.has(place.r, place.c)) return ''
    const lost = content.lost.get(place.r, place.c)
    const kept = lost && fromIds(lost, place.tab.id, this.lists)
    if (kept && losesDigits(kept)) return kept
    const text = this.engine.content(place)
    return text === '' || !this.engine.spilledFrom(place) ? text : ''
  }

  meaning(place: Place): CellText {
    const lost = place.tab.content.lost.get(place.r, place.c)
    return lost ?? toIds(this.text(place), place.tab.id, this.lists)
  }

  numFmt(place: Place): string {
    return numFmtOf(place.tab.content.styles.get(place.r, place.c))
  }

  hold(place: Place): HeldCell {
    const style = place.tab.content.styles.get(place.r, place.c) ?? null
    return [place.r, place.c, this.meaning(place), style]
  }

  *filled(tab: TabView, columns: Iterable<string> = tab.content.usedCols): Generator<Place> {
    for (const c of columns) {
      const col = tab.cols.pos(c)
      if (col < 0) continue
      for (const row of this.engine.rowsWithData(tab.sheet, col)) {
        const r = tab.rows.at(row)
        if (r) yield { tab, sheet: tab.sheet, r, c, row, col }
      }
    }
  }

  typedBox(tab: TabView): [top: number, left: number, bottom: number, right: number] | null {
    let box: [number, number, number, number] | null = null
    for (const c of tab.content.usedCols) {
      const col = tab.cols.pos(c)
      if (col < 0) continue
      const rows = Int32Array.from(this.engine.rowsWithData(tab.sheet, col)).sort()
      const typed = (row: number) => {
        const r = tab.rows.at(row)
        return !!r && this.text({ tab, sheet: tab.sheet, r, c, row, col }) !== ''
      }
      const top = rows.findIndex(typed)
      if (top < 0) continue
      const bottom = rows.findLastIndex(typed)
      const [first, last] = [rows[top]!, rows[bottom]!]
      box = box
        ? [
            Math.min(box[0], first),
            Math.min(box[1], col),
            Math.max(box[2], last),
            Math.max(box[3], col),
          ]
        : [first, col, last, col]
    }
    return box
  }

  dataEnd(tab: TabView, saved = false): Record<Axis, number> {
    const end = { row: 0, col: 0 }
    const { usedCols, shownByPivot } = tab.content
    const kept = (row: number, c: string) => !shownByPivot.has(tab.rows.at(row) ?? '', c)
    for (const c of usedCols) {
      const col = tab.cols.pos(c)
      const last =
        col < 0
          ? -1
          : saved
            ? this.engine
                .rowsWithData(tab.sheet, col)
                .reduce((top, row) => (kept(row, c) ? Math.max(top, row) : top), -1)
            : this.engine.lastRowWithData(tab.sheet, col)
      if (last < 0) continue
      end.row = Math.max(end.row, last + 1)
      end.col = Math.max(end.col, col + 1)
    }
    return end
  }

  hasText(place: Place): boolean {
    const { typed, formulas, shownByPivot } = place.tab.content
    const { r, c } = place
    if (typed.has(r, c) || formulas.has(r, c)) return true
    if (shownByPivot.has(r, c) || this.engine.spilledFrom(place)) return false
    return this.engine.isText(place) || this.engine.content(place) !== ''
  }

  *filledIn(tab: TabView, axis: Axis, id: string): Generator<Place> {
    if (axis === 'col') {
      yield* this.filled(tab, [id])
      return
    }
    const row = tab.rows.pos(id)
    if (row < 0) return
    for (const col of this.engine.columnsWithData(tab.sheet, row)) {
      const c = tab.cols.at(col)
      if (c) yield { tab, sheet: tab.sheet, r: id, c, row, col }
    }
  }

  write(place: Place, text: CellText, asFormat: string | null): void {
    this.remember(place)
    const style = place.tab.content.styles.get(place.r, place.c)
    const was = numFmtOf(style)
    const numFmt = this.enter(place, text, asFormat, was)
    if (numFmt === was) return
    this.setStyle(place, withProp(style, 'num_fmt', numFmt === GENERAL ? undefined : numFmt))
  }

  put(place: Place, text: CellText, style: Style | null): void {
    this.remember(place)
    const was = this.numFmt(place)
    this.setStyle(place, style)
    this.enter(place, text, numFmtOf(style), was)
  }

  refresh(place: Place, text: CellText, always = false): void {
    const want = this.say(place, text)
    if (!always && this.engine.content(place) === want) return
    const numFmt = this.numFmt(place)
    const { fillsCells } = this.engine.type(place, want, numFmt, numFmt)
    this.markFilling(place, fillsCells)
  }

  private markFilling({ tab, r, c }: Place, fillsCells: boolean): void {
    if (fillsCells || tab.content.filling.has(r, c)) this.engine.isFillOrderStale = true
    if (fillsCells) tab.content.filling.set(r, c, true)
    else tab.content.filling.delete(r, c)
  }

  private filling(): Place[] {
    return this.views().flatMap((tab) =>
      Array.from(tab.content.filling.entries()).flatMap(([r, c]) => this.place(tab, r, c) ?? []),
    )
  }

  takeBackFilled(): void {
    if (!this.engine.isCalculated) return
    for (const place of this.filling()) this.engine.takeBackFilled(place, this.numFmt(place))
    this.engine.isCalculated = false
    this.engine.trimHistory()
  }

  evaluate(): void {
    this.takeBackFilled()
    this.engine.evaluate()
    if (!this.engine.isFillOrderStale) return
    const filling = this.filling()
    const isBlocked = filling.some((place) => this.engine.shown(place) === '#SPILL!')
    if (filling.length < 2 || !isBlocked) return
    this.takeBackFilled()
    this.engine.forgetHistory()
    this.engine.evaluate()
  }

  setStyle(place: Place, style: Style | null): void {
    const { styles } = place.tab.content
    if (style && Object.keys(style).length) styles.set(place.r, place.c, style)
    else styles.delete(place.r, place.c)
  }

  remember(place: Place): void {
    if (!this.journal) return
    const { lost, styles, shownByPivot } = place.tab.content
    const text = lost.get(place.r, place.c) ?? this.text(place)
    const style = styles.get(place.r, place.c) ?? null
    const shown = shownByPivot.get(place.r, place.c)
    this.journal.push(() => {
      this.put(place, text, style)
      if (shown) this.showInPivot(place, shown)
    })
  }

  private enter(place: Place, text: CellText, asFormat: string | null, was: string): string {
    const { tab, r, c } = place
    const { typed, formulas, watched, shownByPivot, usedCols } = tab.content
    const said = this.say(place, text)
    typed.delete(r, c)
    shownByPivot.delete(r, c)
    if (said === '') {
      formulas.delete(r, c)
      watched.delete(r, c)
      this.markFilling(place, false)
      this.engine.clear(place)
      return GENERAL
    }
    usedCols.add(c)
    const { numFmt, kept, fillsCells } = this.engine.type(place, said, asFormat, was)
    this.markFilling(place, fillsCells)
    if (isFormula(kept)) formulas.set(r, c, true)
    else formulas.delete(r, c)
    if (isFormula(kept) && this.needsWatching(kept, tab.id)) watched.set(r, c, true)
    else watched.delete(r, c)
    if (!isFormula(kept) && !(isPlain(said) && numFmt === GENERAL)) typed.set(r, c, said)
    return numFmt
  }

  private say(place: Place, text: CellText): string {
    const { tab, r, c } = place
    const said = fromIds(text, tab.id, this.lists)
    const isLong = isFormula(said) && losesDigits(said)
    const ids = isLong && typeof text === 'string' ? toIds(said, tab.id, this.lists) : text
    if (typeof ids !== 'string' && (isLong || hasDead(ids, tab.id, this.lists)))
      tab.content.lost.set(r, c, ids)
    else tab.content.lost.delete(r, c)
    return said
  }

  private needsWatching(formula: string, tabId: string): boolean {
    if (REACHES_EDGE.test(formula)) return true
    if (!formula.includes('!')) return false
    const ids = toIds(formula, tabId, this.lists)
    return (
      typeof ids !== 'string' && ids.some((part) => typeof part !== 'string' && 'ghost' in part)
    )
  }

  showPivot(tab: TabView, id: string, top: number, left: number, table: PivotTable): void {
    table.forEach((values, i) =>
      values.forEach((value, j) => {
        const [r, c] = [tab.rows.at(top + i), tab.cols.at(left + j)]
        const place = r && c ? this.place(tab, r, c) : null
        if (place && value !== '' && this.text(place) === '')
          this.showInPivot(place, { pivot: id, text: String(value) })
      }),
    )
  }

  showInPivot(place: Place, cell: PivotCell): void {
    const asTyped = isPlain(cell.text) || Number.isFinite(Number(cell.text))
    this.engine.type(place, asTyped ? cell.text : `'${cell.text}`, GENERAL, GENERAL)
    place.tab.content.shownByPivot.set(place.r, place.c, cell)
  }

  clearPivot(id: string): void {
    for (const tab of this.views())
      for (const [r, c, { pivot }] of [...tab.content.shownByPivot.entries()]) {
        const place = pivot === id ? this.place(tab, r, c) : null
        if (!place) continue
        this.remember(place)
        tab.content.shownByPivot.delete(r, c)
        this.engine.clear(place)
      }
  }

  *formulas(mentions: (formula: string, tab: TabView) => boolean): Generator<HeldFormula> {
    for (const tab of this.views())
      for (const [r, c] of tab.content.formulas.entries()) {
        const place = this.place(tab, r, c)
        if (!place) continue
        const text = this.engine.content(place)
        if (mentions(text, tab)) yield { tab: tab.id, r, c, ids: this.meaning(place) }
      }
  }

  *fragile(): Generator<HeldFormula> {
    for (const tab of this.views()) {
      for (const [r, c, ids] of tab.content.lost.entries()) yield { tab: tab.id, r, c, ids }
      for (const [r, c] of tab.content.watched.entries()) {
        const place = this.place(tab, r, c)
        if (place) yield { tab: tab.id, r, c, ids: this.meaning(place) }
      }
    }
  }
}
