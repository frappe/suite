import type { CellText } from '../refs'

type ByRow = Map<string, Map<string, CellText>>

export class OwnTexts {
  private readonly tabs = new Map<string, ByRow>()

  get(sheet: string, r: string, c: string): CellText | undefined {
    return this.tabs.get(sheet)?.get(r)?.get(c)
  }

  set(sheet: string, r: string, c: string, text: CellText): void {
    let rows = this.tabs.get(sheet)
    if (!rows) this.tabs.set(sheet, (rows = new Map()))
    let cells = rows.get(r)
    if (!cells) rows.set(r, (cells = new Map()))
    cells.set(c, text)
  }

  *in(sheet: string): Generator<[r: string, c: string, text: CellText]> {
    for (const [r, cells] of this.tabs.get(sheet) ?? [])
      for (const [c, text] of cells) yield [r, c, text]
  }
}
