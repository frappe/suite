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
