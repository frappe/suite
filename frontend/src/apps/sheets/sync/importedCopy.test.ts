import fs from 'node:fs'
import { createRequire } from 'node:module'
import { gunzipSync, gzipSync } from 'node:zlib'
import { initSync } from '@ironcalc/wasm'
import { describe, expect, it, vi } from 'vitest'

import { fromFiles } from './copyFiles'
import { Engine, reserveMemory } from './engine'
import { openFast } from './fastFile'
import {
  importedCopy,
  importWorkbook,
  workbookOf,
  type ImportedWorkbook,
  type TabContent,
} from './importWorkbook'
import { unpacked } from './nextCopy'
import type { CellEdit } from './steps'
import { TestWorkbook } from './test-workbook'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'

const require = createRequire(import.meta.url)
const wasm = initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

const TOP: unknown[][] = [
  ['Item', 'Qty', 'Price', 'Total', 'When', 'Share', 'Code', 'Flag', 'Long'],
  ['Pens', 12, 1.5, '=B2*C2', '03/04/2026', '25%', '007', true, '1234567890123456789'],
  ['Paper', 3, '$4.25', '=B3*C3', '2025-12-31', 0.5, '+44', false, '=1234567890123456789*2'],
  ['Seq', '=Data!A1*2', '=SUM(D2:D3)', '=E2+30', '=NOSUCHFN(1)', "'kept", '', null, '=SEQUENCE(3)'],
]

function workbookWith(rows: number): ImportedWorkbook {
  const main: Record<string, unknown[]> = Object.fromEntries(TOP.map((row, i) => [String(i), row]))
  for (let row = TOP.length; row < rows; row++)
    main[String(row)] = [
      `row ${row}`,
      row * 3,
      `=B${row + 1}*2`,
      row % 7 ? `${row}.5` : 'x y',
      null,
    ]
  const sheet = {
    v: 2,
    sheets: {
      Plan: { rows: main },
      Data: { rows: { '0': [5, 'x'], '1': ['=Plan!B2+1', '  spaced  '] } },
    },
  }
  return {
    sheet,
    formats: {
      Plan: {
        cells: { A1: { bold: true }, C2: { num_fmt: '"$"#,##0.00' } },
        cols: { '3': { italic: true } },
      },
    },
    merge: { Plan: { masterMap: { A6: { r: 5, c: 0, rowSpan: 2, colSpan: 2 } } } },
    view: { Plan: { freezeRows: 1, freezeCols: 1, rowH: { '1': 30 }, hiddenCols: [8] } },
    tabColors: { Data: '#ff0000' },
    imported_from: 'Plan.xlsx',
  }
}

const packed = (saved: ImportedWorkbook) => gzipSync(JSON.stringify(saved))

function opened(answer: ReturnType<typeof importedCopy>) {
  const copy = fromFiles(answer.files.map((file) => unpacked(Buffer.from(file, 'base64'))))
  const fast = answer.fast && gunzipSync(Buffer.from(answer.fast, 'base64'))
  const fromFast = openFast(JSON.parse(JSON.stringify(copy.head)), fast, APPLY_VERSION)
  return { copy, fromFast }
}

describe('reserving the engine memory for an import', () => {
  it('leaves room to type that many cells without growing the memory again', () => {
    const cells = 40_000
    reserveMemory(wasm, cells)
    const reserved = wasm.memory.buffer.byteLength
    const engine = new Engine(null)
    for (let i = 0; i < cells; i++)
      engine.type({ sheet: 0, row: Math.floor(i / 8), col: i % 8 }, `${i}.25`, null, 'general')
    engine.free()

    expect(wasm.memory.buffer.byteLength).toBeLessThan(reserved * 1.05)
  })

  it('is asked for with the number of cells before the first one is typed', () => {
    const typed = vi.spyOn(Engine.prototype, 'type')
    const asked: [cells: number, typedBefore: number][] = []
    importWorkbook(packed(workbookWith(50)), (cells) =>
      asked.push([cells, typed.mock.calls.length]),
    )
    typed.mockRestore()

    expect(asked).toEqual([[222, 0]])
  })
})

describe('the copy of an import', () => {
  it('is the same as typing its cells one step at a time', () => {
    const cells = workbookWith(60).sheet.sheets.Plan!.rows
    const edits = Object.entries(cells).flatMap(([row, values]) =>
      values.flatMap((value, col): CellEdit[] =>
        value === null || value === ''
          ? []
          : [[`0.${Number(row) + 1}`, `0.${col + 1}`, String(value), null, null]],
      ),
    )
    const tab: TabContent = { name: 'Plan', rows: 500_000, cols: 8_192, cells: edits }
    const bulk = workbookOf([tab], false)
    const stepped: SharedWorkbook = workbookOf([{ ...tab, cells: [] }], false)
    stepped.apply({ ops: [{ op: 'set', sheet: '0.1', cells: tab.cells }] })

    expect(JSON.stringify(bulk.save(0))).toBe(JSON.stringify(stepped.save(0)))
  })

  it('of 20,000 cells or more comes with a fast file that opens as the same sheet', () => {
    const answer = importedCopy(packed(workbookWith(5_500)), () => {})
    const { copy, fromFast } = opened(answer)
    expect(copy.head.cells).toBeGreaterThan(20_000)
    expect(fromFast).not.toBeNull()

    const fast = new TestWorkbook(fromFast!)
    const slow = new TestWorkbook(copy)
    slow.evaluate()
    expect(fast.everything()).toEqual(slow.everything())
    expect([fast.shownAt('D2', '0.1'), fast.shownAt('I5', '0.1')]).toEqual(['18', '2'])
    expect(JSON.stringify(fast.save(1))).toBe(JSON.stringify(slow.save(1)))
    expect(answer.notes).toMatchObject({ source: 'Plan.xlsx', unknownCount: 1 })
  })

  it('of fewer cells has no fast file', () => {
    expect(importedCopy(packed(workbookWith(40)), () => {}).fast).toBeNull()
  })
})
