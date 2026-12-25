import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import {
  command,
  openEditor,
  settle,
  Sheet,
  shownIn,
  type,
  type Editor,
} from '../../sync/editor/test-editors'
import { parseCellId } from '../../utils/cells'
import { importLocations, type ImportLocation } from './importLocation'
import { useExportImport } from './useExportImport.js'
import { useSheetTabs } from './useSheetTabs.js'

const toast = vi.hoisted(() => ({
  info: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => 'busy'),
  success: vi.fn(),
  dismiss: vi.fn(),
}))
vi.mock('frappe-ui', () => ({ toast }))

async function xlsx(tabs: Record<string, unknown[][]>): Promise<ArrayBuffer> {
  const { utils, write } = await import('xlsx')
  const book = utils.book_new()
  for (const [name, rows] of Object.entries(tabs))
    utils.book_append_sheet(book, utils.aoa_to_sheet(rows), name)
  return write(book, { type: 'array', bookType: 'xlsx' })
}

function picked(buf: ArrayBuffer | string, name: string) {
  const text = typeof buf === 'string' ? buf : ''
  const bytes = typeof buf === 'string' ? new TextEncoder().encode(buf).buffer : buf
  return {
    target: {
      files: [{ name, arrayBuffer: async () => bytes, text: async () => text }],
      value: '',
    },
  }
}

function importer(ed: Editor, where: ImportLocation, { current = 'Main', at = 'A1' } = {}) {
  const run = (kind: string, payload: unknown) => ed.sync.dispatch(command(kind, payload))
  const currentSheet = ref(current)
  const { formats, ...stores } = ed.stores
  const tabs = useSheetTabs({
    names: () => ed.client.sheets,
    run,
    currentSheet,
    formats,
    extras: Object.values(stores),
    getGrid: () => null,
    activeCell: ref('A1'),
    showInput: () => {},
    refreshActiveFormat: () => {},
    settled: () => ed.client.idle(),
  })
  const extent = async (sheet: string) => {
    const { cells } = await ed.client.usedCells({ sheet })
    let [maxRow, maxCol] = [-1, -1]
    for (let i = 0; i < cells.length; i += 2) {
      maxRow = Math.max(maxRow, (cells[i] ?? 0) - 1)
      maxCol = Math.max(maxCol, (cells[i + 1] ?? 0) - 1)
    }
    return maxRow < 0 ? null : { maxRow, maxCol }
  }
  const asked: number[] = []
  const dropped: string[] = []
  const facts: unknown[] = []
  const io = useExportImport({
    cells: {
      write: (sheet: string, map: Record<string, string>) =>
        run('batch', {
          commands: Object.entries(map).map(([id, input]) => {
            const { row, col } = parseCellId(id) ?? { row: 0, col: 0 }
            return command('setInput', { sheet, row: row + 1, col: col + 1, input })
          }),
        }),
      addSheet: (name: string) => run('addSheet', { name }),
      extent,
      usedCells: async (sheet: string) => {
        const { cells } = await ed.client.usedCells({ sheet })
        return Array.from({ length: cells.length / 2 }, (_, i) => ({
          row: (cells[2 * i] ?? 1) - 1,
          col: (cells[2 * i + 1] ?? 1) - 1,
        }))
      },
      idle: () => ed.client.idle(),
    },
    sheetNames: () => tabs.sheetNames.value,
    currentSheet,
    getCurrentTitle: () => 'Budget',
    getFormats: () => formats,
    getMerge: () => stores.merge,
    getCondFormat: () => stores.condFormat,
    getCharts: () => stores.charts,
    getHiddenGridlines: () => stores.hiddenGridlines,
    getTabColors: () => stores.tabColors,
    renameSheet: tabs.renameSheet,
    deleteSheet: tabs.deleteSheet,
    reorderSheets: tabs.reorderSheets,
    clearLooks: tabs.clearLooks,
    dropNames: (sheet: string) => dropped.push(sheet),
    getActiveCell: () => parseCellId(at),
    askLocation: async (file: { sheets: number }) => {
      asked.push(file.sheets)
      facts.push(file)
      return where
    },
    repopulateGrid: () => {},
    syncNames: tabs.syncNames,
    switchSheet: tabs.switchSheet,
    syncFlags: () => {},
    isDirty: ref(false),
    holdSaves: async (run: () => Promise<unknown>) => {
      const out = await run()
      await ed.sync.commit()
      return out
    },
  })
  return { ...io, asked, facts, tabs, dropped }
}

async function twoPeople() {
  const sheet = new Sheet()
  const ann = await openEditor(sheet, 'ann')
  const ben = await openEditor(sheet, 'ben')
  await type(ann, { A1: 'old', B2: '15%' })
  await type(ann, { A1: 'kept' }, 'Data')
  await settle()
  return { sheet, ann, ben }
}

async function undone(ed: Editor) {
  await ed.sync.undo()
  await settle()
}

describe('import location choices', { timeout: 30_000 }, () => {
  it('lists the choices, disabling the one-sheet ones for a file with many sheets', () => {
    expect(importLocations(1).map((o) => [o.label, o.disabled])).toEqual([
      ['Insert new sheet(s)', false],
      ['Replace spreadsheet', false],
      ['Replace current sheet', false],
      ['Append to current sheet', false],
      ['Replace data at selected cell', false],
    ])
    expect(importLocations(2).map((o) => [o.value, o.disabled])).toEqual([
      ['insert', false],
      ['replaceBook', false],
      ['replaceTab', true],
      ['append', true],
      ['atCell', true],
    ])
  })

  it('cancels the import when no place is picked', async () => {
    const [write, addSheet] = [vi.fn(), vi.fn()]
    const cancelled = useExportImport({
      cells: { write, addSheet, idle: async () => {} },
      sheetNames: () => ['Main'],
      currentSheet: ref('Main'),
      getCurrentTitle: () => 't',
      repopulateGrid: () => {},
      syncNames: () => {},
      switchSheet: () => {},
      syncFlags: () => {},
      isDirty: ref(false),
      askLocation: async () => null,
    })
    await cancelled.importXLSX(picked(await xlsx({ New: [['x']] }), 'book.xlsx'))
    await cancelled.importCSV(picked('x\n', 'data.csv'))
    expect([write.mock.calls, addSheet.mock.calls]).toEqual([[], []])
  })

  it('tells the dialog the file and the spreadsheet it will land in', async () => {
    const { ann } = await twoPeople()
    const io = importer(ann, 'insert', { at: 'C3' })
    await io.importXLSX(picked(await xlsx({ Plan: [['p'], ['q']], Costs: [['c']] }), 'book.xlsx'))
    await io.importCSV(picked('a,b\n1,2\n', 'sales-q4.csv'))
    await settle()
    expect(io.facts).toEqual([
      {
        name: 'book.xlsx',
        sheets: 2,
        insertTabs: ['Plan', 'Costs'],
        fillsBlank: false,
        rows: 3,
        current: 'Main',
        cell: 'C3',
        lastRow: 2,
        bookTabs: 2,
      },
      {
        name: 'sales-q4.csv',
        sheets: 1,
        insertTabs: ['sales-q4'],
        fillsBlank: false,
        rows: 2,
        current: 'Plan',
        cell: 'C3',
        lastRow: 2,
        bookTabs: 4,
      },
    ])
  })

  it('tells the dialog the tab name a file will really get when its name is taken', async () => {
    const { ann } = await twoPeople()
    const io = importer(ann, 'insert')
    await io.importCSV(picked('a\n', 'Main.csv'))
    await settle()
    expect(io.facts).toMatchObject([{ insertTabs: ['Main (2)'], fillsBlank: false }])
  })

  it('inserts new sheets, as before, with a suffix on a name already used', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'insert')
    await io.importXLSX(picked(await xlsx({ Main: [['new']], Plan: [['p']] }), 'book.xlsx'))
    await settle()
    expect(io.asked).toEqual([2])
    expect(ben.client.sheets).toEqual(['Main', 'Data', 'Main (2)', 'Plan'])
    expect(await shownIn(ben, 'Main (2)')).toEqual({ A1: 'new' })
  })

  it("replaces the spreadsheet: the file's sheets only, in the file's order, same names reused in place, old names dropped, and one undo brings the old back", async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'replaceBook')
    const file = await xlsx({ Plan: [['p']], Main: [['new', { f: 'Plan!A1' }]] })
    await io.importXLSX(picked(file, 'book.xlsx'))
    await vi.waitFor(() => expect(ben.client.sheets).toEqual(['Plan', 'Main']))
    expect(ann.client.sheets).toEqual(['Plan', 'Main'])
    expect(io.tabs.sheetNames.value).toEqual(['Plan', 'Main'])
    expect(io.dropped.toSorted()).toEqual(['Data', 'Main'])
    expect(await shownIn(ben, 'Main', true)).toEqual({ A1: 'new new', B1: '=Plan!A1 p' })
    expect(await shownIn(ben, 'Plan')).toEqual({ A1: 'p' })

    await undone(ann)
    await vi.waitFor(() => expect(ben.client.sheets).toEqual(['Main', 'Data']))
    expect(ann.client.sheets).toEqual(['Main', 'Data'])
    expect(await shownIn(ben, 'Main')).toEqual({ A1: 'old', B2: '15%' })
    expect(await shownIn(ben, 'Data')).toEqual({ A1: 'kept' })
  })

  it('replaces the spreadsheet with a file of the same sheets with no copies named (2)', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'replaceBook')
    await io.importXLSX(picked(await xlsx({ Main: [['m']], Data: [['d']] }), 'book.xlsx'))
    await settle()
    expect(ben.client.sheets).toEqual(['Main', 'Data'])
    expect([await shownIn(ben, 'Main'), await shownIn(ben, 'Data')]).toEqual([
      { A1: 'm' },
      { A1: 'd' },
    ])
  })

  it('replaces the current sheet, cells and formats, keeping its name and the other sheets', async () => {
    const { ann, ben } = await twoPeople()
    ann.stores.formats.set('A1', { bold: true }, 'Main')
    await ann.sync.commit()
    await settle()
    const io = importer(ann, 'replaceTab')
    await io.importCSV(picked('x,0.5\n', 'data.csv'))
    await settle()
    expect(ben.client.sheets).toEqual(['Main', 'Data'])
    expect(await shownIn(ben, 'Main')).toEqual({ A1: 'x', B1: '0.5' })
    expect(ben.stores.formats.get('A1', 'Main').bold).toBeFalsy()
    expect(await shownIn(ben, 'Data')).toEqual({ A1: 'kept' })

    await undone(ann)
    expect(await shownIn(ben, 'Main')).toEqual({ A1: 'old', B2: '15%' })
    expect(ben.stores.formats.get('A1', 'Main').bold).toBe(true)
  })

  it('appends below the last row with data, moving formulas with their cells', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'append')
    const file = await xlsx({ Sales: [[2, { f: 'A1*2' }]] })
    await io.importXLSX(picked(file, 'sales.xlsx'))
    await settle()
    expect(ben.client.sheets).toEqual(['Main', 'Data'])
    expect(await shownIn(ben, 'Main', true)).toEqual({
      A1: 'old old',
      B2: '0.15 15%',
      A3: '2 2',
      B3: '=A3*2 4',
    })

    await undone(ann)
    expect(await shownIn(ben, 'Main')).toEqual({ A1: 'old', B2: '15%' })
  })

  it('replaces data from the selected cell, leaving the rest of the sheet', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'atCell', { current: 'Data', at: 'C5' })
    await io.importCSV(picked('a,b\n1,2\n', 'data.csv'))
    await settle()
    expect(await shownIn(ben, 'Data')).toEqual({ A1: 'kept', C5: 'a', D5: 'b', C6: '1', D6: '2' })

    await undone(ann)
    expect(await shownIn(ben, 'Data')).toEqual({ A1: 'kept' })
  })

  it('inserts a CSV as a new sheet named after the file', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'insert')
    await io.importCSV(picked('a\n', 'Q4 costs.csv'))
    await settle()
    expect(ben.client.sheets).toEqual(['Main', 'Data', 'Q4 costs'])
    expect(await shownIn(ben, 'Q4 costs')).toEqual({ A1: 'a' })
  })

  it('replaces the spreadsheet with a CSV whose name matches no sheet, leaving only the new sheet', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'replaceBook')
    await io.importCSV(picked('a\n', 'Q4.csv'))
    await settle()
    expect(ben.client.sheets).toEqual(['Q4'])
    expect(await shownIn(ben, 'Q4')).toEqual({ A1: 'a' })

    await undone(ann)
    expect(ben.client.sheets).toEqual(['Main', 'Data'])
  })

  it('names a CSV sheet so the engine takes it when the file name is long or has : or /', async () => {
    const { ann, ben } = await twoPeople()
    const io = importer(ann, 'insert')
    const file = 'Q1: costs / customer list export December 2026.csv'
    await io.importCSV(picked('a\n', file))
    await io.importCSV(picked('b\n', file))
    await settle()
    expect(ben.client.sheets).toEqual([
      'Main',
      'Data',
      'Q1_ costs _ customer list expor',
      'Q1_ costs _ customer list e (2)',
    ])
    expect(await shownIn(ben, 'Q1_ costs _ customer list expor')).toEqual({ A1: 'a' })
    expect(await shownIn(ben, 'Q1_ costs _ customer list e (2)')).toEqual({ A1: 'b' })
  })

  it('replaces the spreadsheet with a file over 1 MiB in grouped parts, and one undo takes it all back', async () => {
    const { sheet, ann, ben } = await twoPeople()
    const rows = Array.from({ length: 1000 }, (_, r) =>
      Array.from({ length: 12 }, (_, c) => `${r}:${c}:`.padEnd(100, 'x')),
    )
    const head = sheet.server.head
    const io = importer(ann, 'replaceBook')
    await io.importXLSX(picked(await xlsx({ Big: rows }), 'big.xlsx'))
    await vi.waitFor(() => expect(ben.client.sheets).toEqual(['Big']), { timeout: 20_000 })
    expect(sheet.server.head - head).toBeGreaterThan(1)
    const shown = await shownIn(ben, 'Big')
    expect([shown.A1, shown.L1000]).toEqual([rows[0]![0], rows[999]![11]])

    await undone(ann)
    await vi.waitFor(() => expect(ben.client.sheets).toEqual(['Main', 'Data']), { timeout: 20_000 })
    expect(await shownIn(ben, 'Main')).toEqual({ A1: 'old', B2: '15%' })
    expect(await shownIn(ben, 'Data')).toEqual({ A1: 'kept' })
  })
})
