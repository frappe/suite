import fs from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@ironcalc/wasm'

import type { OpenedCopy, SavedCopy } from './copy'
import { openFast } from './fastFile'
import type { CellEdit, Step } from './steps'
import { SharedWorkbook } from './workbook'

const require = createRequire(import.meta.url)
initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

export const MAIN = '0.1'
export const DATA = '0.2'

type Values = Record<string, string>

function place(cell: string): [row: string, col: string] {
  const [, letters = 'A', digits = '1'] = /^([A-Z])(\d+)$/.exec(cell) ?? []
  return [`0.${digits}`, `0.${letters.charCodeAt(0) - 64}`]
}

export const edits = (cells: Values): CellEdit[] =>
  Object.entries(cells).map(([cell, text]) => [...place(cell), text, null, null])

export const set = (cells: Values, sheet = MAIN): Step => ({
  op: 'set',
  sheet,
  cells: edits(cells),
})

export const emptyCopy: SavedCopy = {
  head: {
    schema: 1,
    engine: '0.9.0',
    rev: 0,
    cells: 0,
    locale: 'en',
    names: [],
    styles: [null],
    tabs: [
      { id: MAIN, name: 'Main', alive: 1, rows: [[0, 1, 1000, 1]], cols: [[0, 1, 26, 1]] },
      { id: DATA, name: 'Data', alive: 1, rows: [[0, 1, 1000, 1]], cols: [[0, 1, 26, 1]] },
    ],
  },
  chunks: {},
}

const noOldCopy = (): SavedCopy => {
  throw new Error('No older copy in this test')
}

export class TestWorkbook extends SharedWorkbook {
  constructor(copy: SavedCopy | OpenedCopy = emptyCopy, oldCopy = noOldCopy) {
    super(copy, oldCopy)
  }

  do(...ops: Step[]): this {
    this.apply({ ops })
    this.evaluate()
    return this
  }

  private at(cell: string, sheet: string): [string, string, string] {
    const [, letters = 'A', digits = '1'] = /^([A-Z]+)(\d+)$/.exec(cell) ?? []
    const tab = this.lists.tab(sheet)
    const row = tab?.rows.at(Number(digits) - 1) ?? ''
    const col = tab?.cols.at(letters.charCodeAt(0) - 65) ?? ''
    return [sheet, row, col]
  }

  textAt(cell: string, sheet = MAIN): string | null {
    return this.cellText(...this.at(cell, sheet))
  }

  shownAt(cell: string, sheet = MAIN): string | null {
    return this.shown(...this.at(cell, sheet))
  }

  styleAt(cell: string, sheet = MAIN) {
    return this.style(...this.at(cell, sheet))
  }

  reopened(): TestWorkbook {
    const copy: SavedCopy = JSON.parse(JSON.stringify(this.save(1)))
    const workbook = new TestWorkbook(copy)
    workbook.evaluate()
    return workbook
  }

  reopenedFast(oldCopy = noOldCopy): TestWorkbook {
    const { head } = this.save(1)
    const file = this.saveFast(head, 1)
    const opened = openFast(JSON.parse(JSON.stringify(head)), file, 1)
    if (!opened) throw new Error('The fast file was not used')
    return new TestWorkbook(opened, oldCopy)
  }

  everything() {
    const cells: Record<string, unknown[]> = {}
    for (const { id, name, rows, cols } of this.lists.live())
      for (let row = 0; row < Math.min(rows.length, 80); row++)
        for (let col = 0; col < Math.min(cols.length, 14); col++) {
          const at: [string, string, string] = [id, rows.at(row) ?? '', cols.at(col) ?? '']
          const text = this.cellText(...at)
          const shown = this.shown(...at)
          const style = this.style(...at)
          if (text || shown || Object.keys(style).length)
            cells[`${name}!${String.fromCharCode(65 + col)}${row + 1}`] = [text, shown, style]
        }
    return cells
  }
}
