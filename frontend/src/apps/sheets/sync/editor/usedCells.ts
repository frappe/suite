import type { Run } from '../ids'
import type { Tab } from '../lists'
import { editsOf, type Step } from '../steps'
import type { SharedWorkbook } from '../workbook'

export type Place = [row: number, col: number]

const STEP_CELLS_MAX = 2000

const inOrder = (a: Place, b: Place) => a[0] - b[0] || a[1] - b[1]

function firstFrom(places: readonly Place[], place: Place): number {
  let [low, high] = [0, places.length]
  while (low < high) {
    const mid = (low + high) >> 1
    const at = places[mid]
    if (at && inOrder(at, place) < 0) low = mid + 1
    else high = mid
  }
  return low
}

export class UsedCells {
  private readonly tabs = new Map<string, Place[]>()

  forget(): void {
    this.tabs.clear()
  }

  in(workbook: SharedWorkbook, tab: Tab): readonly Place[] {
    const known = this.tabs.get(tab.id)
    if (known) return known
    const places = Array.from(workbook.filled(tab.id), ([r, c]): Place => [
      tab.rows.pos(r),
      tab.cols.pos(c),
    ]).sort(inOrder)
    this.tabs.set(tab.id, places)
    return places
  }

  inColumns(workbook: SharedWorkbook, tab: Tab, cols: Run[]): Place[] {
    return Array.from(workbook.filled(tab.id, { axis: 'col', ids: cols }), ([r, c]): Place => [
      tab.rows.pos(r),
      tab.cols.pos(c),
    ])
  }

  follow(workbook: SharedWorkbook, steps: readonly Step[]): void {
    for (const step of steps) {
      if (step.op === 'format' || step.op === 'size' || step.op === 'put') continue
      const isSmall = step.op === 'set' && 'cells' in step && step.cells.length <= STEP_CELLS_MAX
      if (isSmall) this.followCells(workbook, step.sheet, editsOf(step))
      else this.forget()
    }
  }

  private followCells(
    workbook: SharedWorkbook,
    sheet: string,
    cells: readonly (readonly [row: string, col: string, ...unknown[]])[],
  ): void {
    const tab = workbook.lists.tab(sheet)
    const places = this.tabs.get(sheet)
    if (!tab || !places) return
    for (const [r, c] of cells) {
      const place: Place = [tab.rows.pos(r), tab.cols.pos(c)]
      const at = firstFrom(places, place)
      const held = places[at]
      const isKnown = !!held && inOrder(held, place) === 0
      const isFilled = !!workbook.cellText(sheet, r, c)
      if (isFilled !== isKnown) places.splice(at, isKnown ? 1 : 0, ...(isFilled ? [place] : []))
    }
  }
}
