import { fromIds, type CellText } from '../refs'
import type { SharedWorkbook } from '../workbook'
import type { FormCell } from './forms'

interface OwnText {
  text: CellText
  base: CellText
  cells?: FormCell[]
}

export class OwnTexts {
  private readonly tabs = new Map<string, Map<string, Map<string, OwnText>>>()

  get(sheet: string, r: string, c: string): OwnText | undefined {
    return this.tabs.get(sheet)?.get(r)?.get(c)
  }

  set(sheet: string, r: string, c: string, own: OwnText): void {
    let rows = this.tabs.get(sheet)
    if (!rows) this.tabs.set(sheet, (rows = new Map()))
    let cells = rows.get(r)
    if (!cells) rows.set(r, (cells = new Map()))
    cells.set(c, own)
  }

  note(sheet: string, { r, c, text, before, isAgain }: FormCell): void {
    const held = isAgain ? this.get(sheet, r, c) : undefined
    const base = held ? held.base : before
    this.set(sheet, r, c, { text, base })
  }

  *in(sheet: string): Generator<[r: string, c: string]> {
    for (const [r, cells] of this.tabs.get(sheet) ?? []) for (const c of cells.keys()) yield [r, c]
  }

  waitingFor(workbook: SharedWorkbook, sheet: string, r: string, c: string): CellText | undefined {
    const own = this.get(sheet, r, c)
    if (!own) return undefined
    const isUnchanged =
      (workbook.cellText(sheet, r, c) ?? '') === fromIds(own.base, sheet, workbook.lists)
    return isUnchanged ? own.text : undefined
  }
}
