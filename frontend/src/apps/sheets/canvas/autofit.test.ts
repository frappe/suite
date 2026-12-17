import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import { createAutofit, type MeasureContext } from './autofit.js'
import { chipFont } from './chip-geometry.js'
import { createGrid } from './index.js'
import { createMockCtx, TrackingCanvas } from './painters/test-utils.js'
import type { CellFormat, CellProvider, CellValue, SelRange, ViewSnapshot } from './types.js'

const measured: { font: string; spacing: string | undefined }[] = []

function measureCtx(): MeasureContext {
  return {
    font: '',
    letterSpacing: '0px',
    save() {},
    restore() {},
    measureText(text: string) {
      measured.push({ font: this.font, spacing: this.letterSpacing })
      return fromPartial<TextMetrics>({
        width: text.length * (/ 600 /.test(this.font) ? 12 : 10),
      })
    },
  }
}

function setup(
  cells: { [id: string]: CellValue },
  formats: { [id: string]: CellFormat } = {},
  colWidth = 100,
) {
  return createAutofit(
    {
      ctx: measureCtx(),
      colWidth: () => colWidth,
      cellIds: () => Object.keys(cells),
      valueAt: (id) => cells[id],
      formatAt: (id) => formats[id] ?? {},
    },
    24,
  )
}

const firstCol = (fit: ReturnType<typeof setup>) => fit.fitColWidths((c) => c === 0).get(0)

describe('fitting a column', () => {
  it('measures with the font and tracking the grid draws', () => {
    vi.stubGlobal('CanvasRenderingContext2D', TrackingCanvas)
    measured.length = 0
    const fmt = { bold: true, fontSize: 20, fontFamily: 'Georgia, serif' }
    firstCol(setup({ A1: 'hello' }, { A1: fmt }))
    vi.unstubAllGlobals()
    expect(measured).toContainEqual({ font: chipFont(fmt), spacing: '0.4px' })
  })

  it('fits the longest value plus padding', () => {
    const fit = setup({ A1: 'abc', A2: 'abcdefghij', B1: 'a much longer value in another column' })
    expect(firstCol(fit)).toBe(10 * 10 + 12)
  })

  it('fits a line wider than 600 px to its full width', () => {
    expect(firstCol(setup({ A1: 'x'.repeat(100) }))).toBe(100 * 10 + 12)
  })

  it('never goes below the minimum or above the safety limit', () => {
    expect(firstCol(setup({ A1: 'x' }))).toBe(40)
    expect(firstCol(setup({ A1: 'x'.repeat(1000) }))).toBe(5000)
  })

  it('fits a cell with several lines to its longest line', () => {
    const longest = 'Performance Management'
    const lines = ['Leave Management', longest, 'Payroll', 'Taxation', 'Expense Mgmt.']
    const oneLine = firstCol(setup({ A1: longest }))
    expect(oneLine).toBe(longest.length * 10 + 12)
    expect(firstCol(setup({ A1: lines.join('\n') }))).toBe(oneLine)
    expect(firstCol(setup({ A1: lines.join('\r\n') }))).toBe(oneLine)
  })

  it('ignores wrapped cells, which grow their row instead', () => {
    const fit = setup({ A1: 'x'.repeat(30), A2: 'x' }, { A1: { textWrap: 'wrap' } })
    expect(firstCol(fit)).toBe(40)
  })
})

const firstRow = (fit: ReturnType<typeof setup>) => fit.measureRows((r) => r === 0).get(0)?.height

describe('fitting a row', () => {
  it('fits the cell with the most lines', () => {
    const fit = setup({ A1: 'one', B1: 'one\ntwo\nthree' })
    expect(firstRow(fit)).toBe(3 * 16 + 6)
  })

  it('counts soft-wrapped lines in wrap mode', () => {
    const fit = setup({ A1: 'aaaa bbbb cccc' }, { A1: { textWrap: 'wrap' } }, 50)
    expect(firstRow(fit)).toBe(3 * 16 + 6)
  })

  it('grows for a word moved whole to the next line', () => {
    const fit = setup({ A1: 'ab cd ef' }, { A1: { textWrap: 'wrap' } }, 50)
    expect(firstRow(fit)).toBe(3 * 16 + 6)
  })

  it('keeps at least the default height', () => {
    expect(firstRow(setup({ A1: 'one' }))).toBe(24)
  })
})

describe('measuring rows with pending writes', () => {
  const rowsOf = (fit: ReturnType<typeof setup>, edits: { [id: string]: CellValue }) =>
    Object.fromEntries(fit.measureRows(() => true, edits))

  it('measures the written value in place of what the cell shows', () => {
    const fit = setup({ A1: 'one' })
    expect(rowsOf(fit, { A1: 'a\nb\nc' })[0]).toEqual({ height: 3 * 16 + 6, tall: true })
    expect(rowsOf(fit, { B1: 'a\nb' })[0]).toEqual({ height: 2 * 16 + 6, tall: true })
    expect(rowsOf(fit, { A3: 'x\ny' })[2]).toEqual({ height: 2 * 16 + 6, tall: true })
  })

  it('measures every row a batch writes, as a paste or fill does', () => {
    const fit = setup({ A1: 'a\nb', A2: 'x' })
    expect(rowsOf(fit, { A1: 'short', A2: '1\n2\n3', B4: '' })).toEqual({
      0: { height: 24, tall: false },
      1: { height: 3 * 16 + 6, tall: true },
    })
  })

  it('drops a cleared cell, so its row shrinks back', () => {
    const fit = setup({ A1: 'a\nb\nc', B1: 'one' })
    expect(rowsOf(fit, { A1: '' })[0]).toEqual({ height: 24, tall: false })
    expect(rowsOf(setup({ A1: 'a\nb' }), { A1: '' })).toEqual({})
  })

  it('keeps the shown value for a formula, whose result is not known yet', () => {
    const fit = setup({ A1: 'x\ny' })
    expect(rowsOf(fit, { A1: '="a"&CHAR(10)&"b"&CHAR(10)&"c"' })[0].height).toBe(2 * 16 + 6)
  })

  it('counts a wrapped cell as tall even when its text fits one line', () => {
    const fit = setup({}, { A1: { textWrap: 'wrap' } })
    expect(rowsOf(fit, { A1: 'short' })[0]).toEqual({ height: 24, tall: true })
  })
})

describe('measureRows', () => {
  it('fits every matching row in one pass and skips empty rows', () => {
    const fit = setup(
      { A1: 'aaaa bbbb cccc', A2: 'plain', B3: 'x\ny', A5: 'other' },
      { A1: { textWrap: 'wrap' } },
      50,
    )
    const rows = fit.measureRows((r) => r <= 3)
    expect(Object.fromEntries(rows)).toEqual({
      0: { height: 3 * 16 + 6, tall: true },
      1: { height: 24, tall: false },
      2: { height: 2 * 16 + 6, tall: true },
    })
  })
})

describe('wrappedRows', () => {
  it('lists the rows with a wrapped cell in the given columns', () => {
    const fit = setup(
      { A1: 'long text', B2: 'long text', A3: 'not wrapped', A4: 'long' },
      { A1: { textWrap: 'wrap' }, B2: { textWrap: 'wrap' }, A4: { textWrap: 'wrap' } },
    )
    expect(fit.wrappedRows(new Set([0])).sort()).toEqual([0, 3])
    expect(fit.wrappedRows(new Set())).toEqual([])
  })
})

describe('fitting rows from a tab', () => {
  const TWO_LINES = 38
  const THREE_LINES = 54
  const ONE_LINE = 26

  function grid(sel: Partial<SelRange>, cells: CellProvider = {}) {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const g = createGrid(canvas, {
      cells: { getStyle: () => ({}), ...cells },
      host: { canEdit: () => true },
    })
    g.resize(800, 600)
    g.batchSetCells({ A2: 'a\nb', B3: 'a\nb\nc', A4: 'a', A6: 'a\nb' })
    const view: Partial<ViewSnapshot> = {
      rowH: { 1: 100, 3: 70, 5: 90, 6: 80 },
      manualRows: [1, 3, 5, 6],
    }
    g.viewRestore(view)
    g.setSelection(sel)
    return g
  }
  const heights = (g: ReturnType<typeof grid>, rows: number[]) => rows.map((r) => g.getRowHeight(r))

  it('fits each selected row to its own text, none of them sized by hand after', async () => {
    const g = grid({ r0: 1, c0: 0, r1: 3, c1: 0, mode: 'row' })
    await g.autoFitRow(2)
    expect(heights(g, [1, 2, 3, 5])).toEqual([TWO_LINES, THREE_LINES, ONE_LINE, 90])
    expect(g.viewSnapshot().manualRows).toEqual([5, 6])
  })

  it('fits only the row asked for when it is outside the selected rows', async () => {
    const g = grid({ r0: 1, c0: 0, r1: 3, c1: 0, mode: 'row' })
    await g.autoFitRow(5)
    expect(heights(g, [1, 2, 3, 5])).toEqual([100, 26, 70, TWO_LINES])
    expect(g.viewSnapshot().manualRows).toEqual([1, 3, 6])
  })

  it('fits only the row asked for when cells, not whole rows, are selected', async () => {
    const g = grid({ r0: 1, c0: 0, r1: 3, c1: 1, mode: 'cell' })
    await g.autoFitRow(2)
    expect(heights(g, [1, 2, 3])).toEqual([100, THREE_LINES, 70])
  })

  it('fits every row it is given when cells are selected', async () => {
    const g = grid({ r0: 1, c0: 0, r1: 3, c1: 1, mode: 'cell' })
    await g.autoFitRow(1, 3)
    expect(heights(g, [1, 2, 3, 5])).toEqual([TWO_LINES, THREE_LINES, ONE_LINE, 90])
  })

  it('fits every row when the whole sheet is selected, an empty one to the default', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 0, c1: 0, mode: 'all' })
    await g.autoFitRow(0)
    expect(heights(g, [0, 1, 2, 3, 4, 5, 6])).toEqual([
      26,
      TWO_LINES,
      THREE_LINES,
      ONE_LINE,
      26,
      TWO_LINES,
      26,
    ])
    expect(g.viewSnapshot().manualRows).toEqual([])
  })

  it('measures text the grid has not loaded yet', async () => {
    const g = grid(
      { r0: 0, c0: 0, r1: 0, c1: 0, mode: 'all' },
      { readDisplays: async (ids) => new Map(ids.map((id) => [id, 'a\nb\nc'])) },
    )
    await g.autoFitRow(0)
    expect(heights(g, [0, 1, 2, 3, 4, 5])).toEqual([
      ONE_LINE,
      THREE_LINES,
      THREE_LINES,
      THREE_LINES,
      ONE_LINE,
      THREE_LINES,
    ])
  })

  it('fits every row with data in the selected columns', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 999, c1: 0, mode: 'col' })
    await g.autoFitRow(3, 3, { dataInSelection: true })
    expect(heights(g, [1, 2, 3, 5, 6])).toEqual([TWO_LINES, 26, ONE_LINE, TWO_LINES, 80])
  })

  it('fits only the row whose border was double-clicked while whole columns are selected', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 999, c1: 0, mode: 'col' })
    await g.autoFitRow(3)
    expect(heights(g, [1, 2, 3, 5, 6])).toEqual([100, 26, ONE_LINE, 90, 80])
  })

  it('refits wrapped rows to text the grid has not loaded yet', async () => {
    const g = grid(
      { r0: 0, c0: 0, r1: 999, c1: 25, mode: 'all' },
      { readDisplays: async (ids) => new Map(ids.map((id) => [id, 'a\nb\nc\nd'])) },
    )
    await g.refitRows(0, 999)
    expect(heights(g, [2, 4])).toEqual([4 * 16 + 6, 26])
  })

  it('changes nothing when the sheet was switched while its text was read', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 0, c1: 0, mode: 'all' }, { readDisplays: async () => null })
    await g.autoFitRow(0)
    expect(heights(g, [1, 3, 5, 6])).toEqual([100, 70, 90, 80])
    expect(g.viewSnapshot().manualRows).toEqual([1, 3, 5, 6])
  })
})

describe('refitting rows after wrap is turned on', () => {
  const FOUR_LINES = 4 * 16 + 6
  const ROWS = Array.from({ length: 1000 }, (_, r) => r)

  function grid(readDisplays: CellProvider['readDisplays']) {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const g = createGrid(canvas, {
      cells: { getStyle: () => ({ textWrap: 'wrap' }), readDisplays },
      host: { canEdit: () => true },
    })
    g.resize(800, 600)
    g.batchSetCells(Object.fromEntries(ROWS.map((r) => [`A${r + 1}`, 'a'])))
    g.setSelection({ r0: 0, c0: 0, r1: 999, c1: 0, mode: 'col' })
    return g
  }
  const heights = (g: ReturnType<typeof grid>) => ROWS.map((r) => g.getRowHeight(r))
  const lateRead = () => {
    let answer: (shown: ReadonlyMap<string, CellValue>) => void = () => {}
    const read = vi.fn(
      (ids: readonly string[]) =>
        new Promise<ReadonlyMap<string, CellValue>>((resolve) => {
          answer = resolve
          void ids
        }),
    )
    const finish = () => answer(new Map(read.mock.calls[0][0].map((id) => [id, 'a\nb\nc\nd'])))
    return { read, finish }
  }

  it('refits every row once the text is read', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    finish()
    await refit
    expect(heights(g)).toEqual(ROWS.map(() => FOUR_LINES))
  })

  it('keeps the heights an undo restored while the text was read', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    const undone = g.holdRefits()
    g.viewRestore({ rowH: { 2: 50, 7: 60 }, manualRows: [] })
    undone('undo')
    finish()
    await refit
    expect(heights(g)).toEqual(ROWS.map((r) => ({ 2: 50, 7: 60 })[r] ?? 26))
  })

  it('keeps the heights an undo restored when the text arrives during the undo', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    const undone = g.holdRefits()
    g.viewRestore({ rowH: { 2: 50, 7: 60 }, manualRows: [] })
    finish()
    await new Promise((settle) => setTimeout(settle))
    undone('undo')
    await refit
    expect(heights(g)).toEqual(ROWS.map((r) => ({ 2: 50, 7: 60 })[r] ?? 26))
  })

  it('refits every row when an undo had nothing to undo', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    g.holdRefits()(null)
    finish()
    await refit
    expect(heights(g)).toEqual(ROWS.map(() => FOUR_LINES))
  })

  it('refits every row when an undo had nothing to undo and the text arrives during it', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    const nothing = g.holdRefits()
    finish()
    await new Promise((settle) => setTimeout(settle))
    nothing(null)
    await refit
    expect(heights(g)).toEqual(ROWS.map(() => FOUR_LINES))
  })

  it('refits every row after an undo and a redo', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    g.holdRefits()('undo')
    g.holdRefits()('redo')
    finish()
    await refit
    expect(heights(g)).toEqual(ROWS.map(() => FOUR_LINES))
  })

  it('refits every row when wrap is turned on while an earlier undo is still running', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const undone = g.holdRefits()
    const refit = g.refitRows(0, 999)
    undone('undo')
    finish()
    await refit
    expect(heights(g)).toEqual(ROWS.map(() => FOUR_LINES))
  })

  it('measures the new text of a cell typed into while the text was read', async () => {
    const { read, finish } = lateRead()
    const g = grid(read)
    const refit = g.refitRows(0, 999)
    g.setCell('A5', 'b')
    finish()
    await refit
    expect(heights(g).slice(3, 6)).toEqual([FOUR_LINES, 26, FOUR_LINES])
  })

  it('leaves every height as it was when the text cannot be read', async () => {
    const g = grid(() => Promise.reject(new Error('read failed')))
    const before = heights(g)
    await expect(g.refitRows(0, 999)).resolves.toBeUndefined()
    expect(heights(g)).toEqual(before)
  })
})

describe('fitting columns from a tab', () => {
  const START = { 0: 200, 1: 90, 2: 300, 3: 150, 4: 70 }
  const COLS = [0, 1, 2, 3, 4]

  function grid(sel: Partial<SelRange>, cells: CellProvider = {}) {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(
      fromPartial({ ...createMockCtx(), ...measureCtx() }),
    )
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const g = createGrid(canvas, {
      cells: { getStyle: (id) => (id === 'D1' ? { textWrap: 'wrap' } : {}), ...cells },
      host: { canEdit: () => true },
    })
    g.resize(800, 600)
    g.batchSetCells({
      A1: 'x'.repeat(10),
      B1: 'x'.repeat(20),
      B2: 'x',
      C1: 'x'.repeat(30),
      D1: 'wrapped text',
    })
    g.viewRestore({ colW: START })
    g.setSelection(sel)
    return g
  }
  const widths = (g: ReturnType<typeof grid>) => COLS.map((c) => g.getColWidth(c))

  it('fits each selected column to its own text', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 99, c1: 1, mode: 'col' })
    await g.autoFitCol(1)
    expect(widths(g)).toEqual([112, 212, 300, 150, 70])
  })

  it('fits only the column asked for when it is outside the selected columns', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 99, c1: 1, mode: 'col' })
    await g.autoFitCol(2)
    expect(widths(g)).toEqual([200, 90, 312, 150, 70])
  })

  it('fits only the column asked for when cells, not whole columns, are selected', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 3, c1: 2, mode: 'cell' })
    await g.autoFitCol(1)
    expect(widths(g)).toEqual([200, 212, 300, 150, 70])
  })

  it('fits every column it is given when cells are selected', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 3, c1: 2, mode: 'cell' })
    await g.autoFitCol(0, 2)
    expect(widths(g)).toEqual([112, 212, 312, 150, 70])
  })

  it('fits the whole sheet, leaving empty and wrapped columns as wide as they were', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 0, c1: 0, mode: 'all' })
    await g.autoFitCol(4)
    expect(widths(g)).toEqual([112, 212, 312, 150, 70])
  })

  it('measures text the grid has not loaded yet', async () => {
    const g = grid(
      { r0: 0, c0: 0, r1: 0, c1: 0, mode: 'all' },
      { readDisplays: async (ids) => new Map(ids.map((id) => [id, 'x'.repeat(40)])) },
    )
    await g.autoFitCol(0)
    expect(widths(g)).toEqual([412, 412, 412, 150, 70])
  })

  it('fits every column with data in the selected rows', async () => {
    const g = grid({ r0: 1, c0: 0, r1: 1, c1: 25, mode: 'row' })
    await g.autoFitCol(4, 4, { dataInSelection: true })
    expect(widths(g)).toEqual([200, 212, 300, 150, 70])
  })

  it('fits only the column whose border was double-clicked while whole rows are selected', async () => {
    const g = grid({ r0: 1, c0: 0, r1: 1, c1: 25, mode: 'row' })
    await g.autoFitCol(4)
    expect(widths(g)).toEqual([200, 90, 300, 150, 70])
  })

  it('changes nothing when the sheet was switched while its text was read', async () => {
    const g = grid({ r0: 0, c0: 0, r1: 0, c1: 0, mode: 'all' }, { readDisplays: async () => null })
    await g.autoFitCol(0)
    expect(widths(g)).toEqual([200, 90, 300, 150, 70])
  })
})

describe('fitting wrapped rows when a sheet opens', () => {
  const FOUR_LINES = 4 * 16 + 6
  const wrapped = new Set(['A1', 'A3', 'A4'])

  function grid() {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const g = createGrid(canvas, {
      cells: {
        getStyle: (id) => (wrapped.has(id) ? { textWrap: 'wrap' } : {}),
        readDisplays: async (ids) => new Map(ids.map((id) => [id, 'a\nb\nc\nd'])),
      },
      host: { canEdit: () => true },
    })
    g.resize(800, 600)
    g.viewRestore({ rowH: { 2: 50, 3: 40 }, manualRows: [3] })
    g.batchSetCells({ A1: 'a', B2: 'a', A3: 'a', A4: 'a' })
    return g
  }

  it('grows a wrapped row that has no saved height, and only that row', async () => {
    const g = grid()
    expect(await g.fitWrappedRows()).toBe(true)
    expect([0, 1, 2, 3].map((r) => g.getRowHeight(r))).toEqual([FOUR_LINES, 26, 50, 40])
  })

  it('reports no change once the rows fit', async () => {
    const g = grid()
    await g.fitWrappedRows()
    expect(await g.fitWrappedRows()).toBe(false)
  })

  it('keeps the fitted height out of the saved view', async () => {
    const g = grid()
    await g.fitWrappedRows()
    expect(g.viewSnapshot().rowH).toEqual({ 2: 50, 3: 40 })
    expect(g.viewSnapshot().manualRows).toEqual([3])
  })

  it('drops the fitted height when another view is restored', async () => {
    const g = grid()
    await g.fitWrappedRows()
    g.viewRestore({ rowH: {}, manualRows: [] })
    expect(g.getRowHeight(0)).toBe(26)
  })

  it('fits nothing when another view is restored while the text is read', async () => {
    const g = grid()
    const fitting = g.fitWrappedRows()
    g.viewRestore({ rowH: {}, manualRows: [] })
    expect(await fitting).toBe(false)
    expect(g.getRowHeight(0)).toBe(26)
  })

  it('drops the fitted height when the wrapped text is cleared', async () => {
    const g = grid()
    await g.fitWrappedRows()
    g.setCell('A1', '')
    g.refitRowsFor({ A1: '' })
    expect(g.getRowHeight(0)).toBe(26)
  })
})

describe('fitting wrapped rows after a change from someone else', () => {
  const FOUR_LINES = 4 * 16 + 6
  const LONG = 'a\nb\nc\nd'

  function grid(wrapped: ReadonlySet<string>) {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const values = new Map([
      ['A1', LONG],
      ['B3', LONG],
      ['C5', LONG],
      ['D7', 'short'],
    ])
    const cells = {
      getStyle: vi.fn((id: string) => (wrapped.has(id) ? { textWrap: 'wrap' as const } : {})),
      getDisplay: (id: string) => values.get(id) ?? '',
      getCellIds: vi.fn(() => [...values.keys()]),
      readDisplays: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, values.get(id)]))),
    }
    const g = createGrid(canvas, { cells, host: { canEdit: () => true }, lazyValues: true })
    g.resize(800, 600)
    return { g, cells, values }
  }

  it('grows only the rows of the changed cells, without reading every cell', async () => {
    const { g, cells } = grid(new Set(['A1', 'B3', 'C5']))
    cells.getCellIds.mockClear()
    expect(await g.fitWrappedRows([{ row: 2, col: 1 }])).toBe(true)
    expect([0, 2, 4].map((r) => g.getRowHeight(r))).toEqual([26, FOUR_LINES, 26])
    expect(cells.getCellIds).not.toHaveBeenCalled()
  })

  it('does no per-cell work on a sheet without wrapped text', async () => {
    const { g, cells } = grid(new Set())
    cells.getCellIds.mockClear()
    cells.getStyle.mockClear()
    expect(await g.fitWrappedRows([{ row: 6, col: 3 }])).toBe(false)
    expect(cells.getCellIds).not.toHaveBeenCalled()
    expect(cells.readDisplays).not.toHaveBeenCalled()
    expect(cells.getStyle).toHaveBeenCalledTimes(1)
  })

  it('keeps the other grown rows when the same sheet view comes in again', async () => {
    const { g } = grid(new Set(['A1', 'B3', 'C5']))
    await g.fitWrappedRows()
    g.viewRestore({ ...g.viewSnapshot(), colW: { 6: 120 } }, { sameSheet: true, keepFits: true })
    await g.fitWrappedRows([{ row: 2, col: 1 }])
    expect([0, 2, 4].map((r) => g.getRowHeight(r))).toEqual([FOUR_LINES, FOUR_LINES, FOUR_LINES])
  })

  it('drops a refit of changed rows when a whole refit starts while it reads', async () => {
    const { g, cells, values } = grid(new Set(['A1', 'B3', 'C5']))
    let release = () => {}
    cells.readDisplays.mockImplementationOnce(
      (ids) =>
        new Promise((resolve) => {
          release = () => resolve(new Map(ids.map((id) => [id, LONG])))
        }),
    )
    const partial = g.fitWrappedRows([{ row: 2, col: 1 }])
    values.set('B3', 'short')
    await g.fitWrappedRows()
    release()
    expect(await partial).toBe(false)
    expect(g.getRowHeight(2)).toBe(26)
  })

  it('shrinks a grown row when its changed text gets short', async () => {
    const { g, values } = grid(new Set(['A1', 'B3', 'C5']))
    await g.fitWrappedRows()
    values.set('B3', 'short')
    expect(await g.fitWrappedRows([{ row: 2, col: 1 }])).toBe(true)
    expect([0, 2, 4].map((r) => g.getRowHeight(r))).toEqual([FOUR_LINES, 26, FOUR_LINES])
  })
})
