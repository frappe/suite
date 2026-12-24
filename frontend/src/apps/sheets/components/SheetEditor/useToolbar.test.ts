import { describe, expect, it, vi } from 'vitest'

import { createFormatsEngine } from '../../engine/formats.js'
import { useToolbar } from './useToolbar.js'

function setup(engineFmts: Record<string, string>, scope?: unknown) {
  const formats = createFormatsEngine()
  const history = { pushOp: vi.fn() }
  const clearEngineFormats = vi.fn(async () => {})
  const toolbar = useToolbar({
    currentSheet: { value: 'Sheet1' },
    formats,
    getGrid: () => ({
      getSelection: () => ({ r0: 0, c0: 0, r1: 1, c1: 1 }),
      getActiveCell: () => 'A1',
      render: vi.fn(),
    }),
    history,
    selectionIds: () => ['A1', 'B1', 'A2', 'B2'],
    syncFlags: vi.fn(),
    getScope: scope ? () => scope : undefined,
    readEngineFormats: async () => engineFmts,
    clearEngineFormats,
  })
  return { toolbar, formats, history, clearEngineFormats }
}

describe('formatting a whole column or row', () => {
  const COLUMN_B = { rect: { r0: 0, c0: 1, r1: 99, c1: 1 }, totalRows: 100, totalCols: 26 }
  const ROW_2 = { rect: { r0: 1, c0: 0, r1: 1, c1: 25 }, totalRows: 100, totalCols: 26 }

  it.each([
    ['column', COLUMN_B],
    ['row', ROW_2],
  ])('reaches the cells of the %s that had their own', (_, scope) => {
    const t = setup({}, scope)
    const own = { color: 'red', align: 'left', fontFamily: 'serif', bold: false }
    t.formats.set('B2', { ...own, italic: true }, 'Sheet1')
    t.formats.setRow(1, own, 'Sheet1')
    t.toolbar.setColor('color', 'blue')
    t.toolbar.setAlign('center')
    t.toolbar.setFontFamily('mono')
    t.toolbar.toggleFmt('bold')
    const changed = { color: 'blue', align: 'center', fontFamily: 'mono', bold: true }
    expect(t.formats.get('B2', 'Sheet1')).toEqual({ ...changed, italic: true })
    expect(t.formats.get(scope === ROW_2 ? 'H2' : 'B50', 'Sheet1')).toEqual(changed)
    expect(t.history.pushOp).toHaveBeenCalledTimes(4)
  })

  it('reaches a cell that was painted plain', () => {
    const t = setup({}, COLUMN_B)
    t.formats.set('B2', { color: null }, 'Sheet1')
    t.toolbar.setColor('color', 'blue')
    expect(t.formats.get('B2', 'Sheet1').color).toBe('blue')
  })
})

describe('a typed format', () => {
  it('is cleared by the General number format, in the same step', async () => {
    const t = setup({ A1: '#,##0%' })
    await t.toolbar.setNumberFormat('')
    expect(t.clearEngineFormats).toHaveBeenCalledWith(['A1'], 'Sheet1')
    expect(t.formats.get('A1', 'Sheet1').numberFormat).toBe('')
    expect(t.history.pushOp).toHaveBeenCalledOnce()
  })

  it('is cleared by painting a plain cell over it, and kept under a painted number format', async () => {
    const t = setup({ A1: '$#,##0' })
    await t.toolbar.paintFormat({ numberFormat: 'percentage' })
    expect(t.clearEngineFormats).not.toHaveBeenCalled()
    await t.toolbar.paintFormat({ bold: true })
    expect(t.clearEngineFormats).toHaveBeenCalledWith(['A1'], 'Sheet1')
    expect(t.formats.get('A1', 'Sheet1')).toEqual({ bold: true, numberFormat: null })
  })
})

describe('clearFormatting', () => {
  it("clears IronCalc's format and the side store, and copies no format into it", async () => {
    const t = setup({ A1: '#,##0%', B1: 'yyyy-mm-dd' })
    t.formats.set('A2', { bold: true }, 'Sheet1')
    await t.toolbar.clearFormatting()
    expect(t.clearEngineFormats).toHaveBeenCalledWith(['A1', 'B1'], 'Sheet1')
    for (const id of ['A1', 'B1', 'A2', 'B2'])
      expect(t.formats.getCellFormat(id, 'Sheet1') ?? {}).toEqual({})
  })

  it.each([
    ['column', { r0: 0, c0: 1, r1: 99, c1: 1 }, ['B1', 'B2', 'B3'], 'C3'],
    ['row', { r0: 2, c0: 0, r1: 2, c1: 25 }, ['A3', 'B3', 'C3'], 'B2'],
  ])('clears every cell of a whole %s, and no other', async (_, rect, cleared, kept) => {
    const t = setup({}, { rect, totalRows: 100, totalCols: 26 })
    t.formats.setCol(1, { italic: true })
    t.formats.setRow(2, { bold: true })
    for (const id of [...cleared, kept]) t.formats.set(id, { color: 'red' })
    const before = t.formats.get(kept)
    await t.toolbar.clearFormatting()
    for (const id of cleared)
      expect(Object.values(t.formats.get(id)).filter((v) => v != null)).toEqual([])
    expect(t.formats.get(kept)).toEqual(before)
  })

  it('leaves no typed format on a cell of a cleared column', async () => {
    const t = setup(
      { A1: '#,##0%' },
      { rect: { r0: 0, c0: 0, r1: 99, c1: 0 }, totalRows: 100, totalCols: 26 },
    )
    await t.toolbar.clearFormatting()
    expect(t.formats.get('A1', 'Sheet1').numberFormat).toBeFalsy()
  })

  it("clears IronCalc's format before the action is committed", async () => {
    const t = setup({ A1: '#,##0%' })
    let pushed = false
    t.clearEngineFormats.mockImplementation(async () => {
      expect(pushed).toBe(false)
    })
    t.history.pushOp.mockImplementation(() => (pushed = true))
    await t.toolbar.clearFormatting()
    expect(t.clearEngineFormats).toHaveBeenCalledOnce()
    expect(t.clearEngineFormats.mock.invocationCallOrder[0]).toBeLessThan(
      t.history.pushOp.mock.invocationCallOrder[0]!,
    )
  })

  it('touches nothing in IronCalc when it formatted nothing', async () => {
    const t = setup({})
    await t.toolbar.clearFormatting()
    expect(t.clearEngineFormats).not.toHaveBeenCalled()
  })
})

describe('menuMarks', () => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  function marks(opts: {
    ids: string[]
    rect: { r0: number; c0: number; r1: number; c1: number }
    drawn?: Record<string, string>
    mergedAway?: string[]
  }) {
    const formats = createFormatsEngine()
    const toolbar = useToolbar({
      currentSheet: { value: 'Sheet1' },
      formats,
      getGrid: () => ({
        getSelection: () => opts.rect,
        getActiveCell: () => opts.ids[0],
        getDrawnAlign: (id: string) => opts.drawn?.[id] ?? 'left',
        render: vi.fn(),
      }),
      history: { pushOp: vi.fn() },
      selectionIds: () => opts.ids,
      isMergedAway: (id: string) => !!opts.mergedAway?.includes(id),
      syncFlags: vi.fn(),
    })
    return { toolbar, formats }
  }
  const A1_A2 = { r0: 0, c0: 0, r1: 1, c1: 0 }

  it('follows the selection on every refresh', async () => {
    const t = marks({ ids: ['A1', 'A2'], rect: A1_A2, drawn: { A1: 'right', A2: 'right' } })
    t.formats.applyToRange(['A1', 'A2'], { valign: 'top', textWrap: 'clip' }, 'Sheet1')
    t.toolbar.refreshActiveFormat()
    await frame()
    expect(t.toolbar.menuMarks.value).toMatchObject({ align: 'right', valign: 'top', wrap: 'clip' })
    t.toolbar.setValign('bottom')
    await frame()
    expect(t.toolbar.menuMarks.value.valign).toBe('bottom')
  })

  it('marks nothing a cell of the selection differs on', async () => {
    const t = marks({ ids: ['A1', 'A2'], rect: A1_A2 })
    t.formats.set('A2', { textWrap: 'wrap' }, 'Sheet1')
    t.toolbar.refreshActiveFormat()
    await frame()
    expect(t.toolbar.menuMarks.value).toMatchObject({ align: 'left', wrap: null })
  })

  it('skips the cells hidden under a merge', async () => {
    const t = marks({ ids: ['A1', 'A2'], rect: A1_A2, mergedAway: ['A2'], drawn: { A1: 'center' } })
    t.formats.set('A1', { textWrap: 'wrap' }, 'Sheet1')
    t.toolbar.refreshActiveFormat()
    await frame()
    expect(t.toolbar.menuMarks.value).toMatchObject({ align: 'center', wrap: 'wrap' })
  })

  it('marks nothing on a selection too big to read, without listing its cells', async () => {
    const selectionIds = vi.fn(() => ['A1'])
    const t = useToolbar({
      currentSheet: { value: 'Sheet1' },
      formats: createFormatsEngine(),
      getGrid: () => ({
        getSelection: () => ({ r0: 0, c0: 0, r1: 99999, c1: 25 }),
        getActiveCell: () => 'A1',
        getDrawnAlign: () => 'left',
        render: vi.fn(),
      }),
      history: { pushOp: vi.fn() },
      selectionIds,
      syncFlags: vi.fn(),
    })
    t.refreshActiveFormat()
    await frame()
    expect(t.menuMarks.value.wrap).toBeNull()
    expect(selectionIds).not.toHaveBeenCalled()
  })

  it('marks the side a value is drawn on once the value arrives', async () => {
    const drawn = { A1: 'left' }
    const t = marks({ ids: ['A1'], rect: { r0: 0, c0: 0, r1: 0, c1: 0 }, drawn })
    t.toolbar.refreshActiveFormat()
    await frame()
    expect(t.toolbar.menuMarks.value.align).toBe('left')
    drawn.A1 = 'right'
    t.toolbar.scheduleMenuMarks()
    await frame()
    expect(t.toolbar.menuMarks.value.align).toBe('right')
  })

  it('runs the number format mark once per frame, only when it may have changed', async () => {
    const markNumberFormat = vi.fn()
    const t = useToolbar({
      currentSheet: { value: 'Sheet1' },
      formats: createFormatsEngine(),
      getGrid: () => ({
        getSelection: () => A1_A2,
        getActiveCell: () => 'A1',
        getDrawnAlign: () => 'left',
        render: vi.fn(),
      }),
      history: { pushOp: vi.fn() },
      selectionIds: () => ['A1', 'A2'],
      syncFlags: vi.fn(),
      markNumberFormat,
    })
    t.scheduleMenuMarks()
    await frame()
    expect(markNumberFormat).not.toHaveBeenCalled()

    for (let i = 0; i < 5; i++) t.scheduleMenuMarks({ numberFormat: i % 2 === 0 })
    expect(markNumberFormat).not.toHaveBeenCalled()
    await frame()
    expect(markNumberFormat).toHaveBeenCalledTimes(1)

    t.scheduleMenuMarks()
    await frame()
    expect(markNumberFormat).toHaveBeenCalledTimes(1)
  })

  it('reads the selection once per frame, and keeps the marks when nothing changed', async () => {
    const t = marks({ ids: ['A1', 'A2'], rect: A1_A2 })
    t.toolbar.refreshActiveFormat()
    await frame()
    const before = t.toolbar.menuMarks.value
    const read = vi.spyOn(t.formats, 'get')
    for (let i = 0; i < 5; i++) t.toolbar.refreshActiveFormat()
    await frame()
    expect(read.mock.calls.filter(([id]) => id === 'A2')).toHaveLength(1)
    expect(t.toolbar.menuMarks.value).toBe(before)
  })
})
