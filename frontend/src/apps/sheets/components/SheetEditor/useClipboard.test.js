import { describe, expect, it, vi } from 'vitest'

import { useClipboard } from './useClipboard.js'

vi.mock('../../utils/clipboard-target.js', () => ({ isCanvasClipboardTarget: () => true }))

function setup(mode, ownsKeyboard = () => true) {
  const history = { push: vi.fn(), pushOp: vi.fn() }
  const sel = { r0: 0, c0: 3, r1: 0, c1: 3 }
  const clipboard = {
    copy: vi.fn(async () => {}),
    cut: vi.fn(async () => {}),
    hasData: () => true,
    getMode: () => mode,
    getPivotBlob: () => null,
    isStale: () => false,
    paste: vi.fn(async () => ({})),
  }
  const grid = { getSelection: () => sel, setMarchingAnts: () => {}, render: () => {} }
  const api = useClipboard({
    clipboard,
    getGrid: () => grid,
    canvasRef: { value: null },
    formulaInputRef: { value: null },
    gridWrapRef: { value: null },
    readOnly: { value: false },
    currentSheet: { value: 'Sheet1' },
    activeCell: { value: 'D1' },
    clipboardHas: { value: true },
    contextMenu: { open: true },
    condFormat: { getRules: () => [] },
    history,
    isDirty: { value: false },
    syncFlags: () => {},
    rectBlocked: () => false,
    flashProtected: () => {},
    showInput: () => {},
    readInputs: async () => ({}),
    pasteAffectedRects: () => [sel],
    cutSourceElsewhere: () => null,
    captureFormatsRange: () => ({}),
    captureValidationRange: () => ({}),
    diffRefs: () => [],
    refitRowsFor: () => null,
    ownsKeyboard,
  })
  return { api, history, clipboard }
}

const pasteEvent = () => ({
  preventDefault: vi.fn(),
  clipboardData: { getData: () => '' },
})

describe('pasting cut cells that hold nothing', () => {
  it('still records the paste, so what followed the cut is saved', async () => {
    for (const paste of [
      (api) => api.onDocPaste(pasteEvent()),
      (api) => api.doPasteSpecial('all'),
    ]) {
      const { api, history } = setup('cut')
      await paste(api)
      expect(history.pushOp.mock.calls.length + history.push.mock.calls.length).toBe(1)
    }
  })

  it('records nothing for a copy that changed nothing', async () => {
    for (const paste of [
      (api) => api.onDocPaste(pasteEvent()),
      (api) => api.doPasteSpecial('all'),
    ]) {
      const { api, history } = setup('copy')
      await paste(api)
      expect(history.pushOp).not.toHaveBeenCalled()
      expect(history.push).not.toHaveBeenCalled()
    }
  })
})

describe('clipboard ownership in a focused call', () => {
  it('leaves copy, cut and paste to Meet chat when the sheet no longer owns the keyboard', async () => {
    const { api, clipboard, history } = setup('copy', () => false)
    const copy = { preventDefault: vi.fn() }
    const cut = { preventDefault: vi.fn() }
    const paste = pasteEvent()

    api.onDocCopy(copy)
    api.onDocCut(cut)
    await api.onDocPaste(paste)

    expect([
      copy.preventDefault.mock.calls.length,
      cut.preventDefault.mock.calls.length,
      paste.preventDefault.mock.calls.length,
      clipboard.copy.mock.calls.length,
      clipboard.cut.mock.calls.length,
      clipboard.paste.mock.calls.length,
      history.push.mock.calls.length + history.pushOp.mock.calls.length,
    ]).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})
