import { describe, expect, it } from 'vitest'

import { isCanvasClipboardTarget } from './clipboard-target.js'

describe('isCanvasClipboardTarget', () => {
  const canvasEl = { tag: 'canvas' }
  const formulaEl = { tag: 'fx-input' }
  const inner = { tag: 'overlay-textarea' }
  const outside = { tag: 'somewhere-else' }
  const gridWrap = { contains: (el: unknown) => el === canvasEl || el === inner }

  const base = { canvasEl, formulaEl, gridWrap }

  it('is false while a cell is being edited, even when the overlay is focused', () => {
    expect(isCanvasClipboardTarget({ ...base, activeEl: inner, editing: true })).toBe(false)
    expect(isCanvasClipboardTarget({ ...base, activeEl: canvasEl, editing: true })).toBe(false)
  })

  it('is true when the canvas itself holds focus (not editing)', () => {
    expect(isCanvasClipboardTarget({ ...base, activeEl: canvasEl, editing: false })).toBe(true)
  })

  it('is false when the formula bar holds focus, so a paste lands in its text', () => {
    expect(isCanvasClipboardTarget({ ...base, activeEl: formulaEl, editing: false })).toBe(false)
  })

  it('is true for any element inside the grid wrapper (not editing)', () => {
    expect(isCanvasClipboardTarget({ ...base, activeEl: inner, editing: false })).toBe(true)
  })

  it('is false when focus is outside the grid entirely', () => {
    expect(isCanvasClipboardTarget({ ...base, activeEl: outside, editing: false })).toBe(false)
  })

  describe('focus on the editor around the grid, after a click on a tab or a toolbar button', () => {
    const bodyEl = { tagName: 'BODY' }
    const tabButton = { tagName: 'BUTTON', closest: () => null }
    const renameInput = { tagName: 'INPUT', closest: () => null }
    const noteBox = { tagName: 'DIV', isContentEditable: true, closest: () => null }
    const dialogButton = { tagName: 'BUTTON', closest: (q: string) => (q ? {} : null) }
    const shellButton = { tagName: 'BUTTON', closest: () => null }
    const editorRoot = {
      contains: (el: unknown) =>
        [canvasEl, inner, tabButton, renameInput, noteBox, dialogButton].includes(el),
    }
    const around = { ...base, editorRoot, bodyEl, editing: false, pageTextSelected: false }

    it('is true when nothing holds focus, as after a click on another sheet tab', () => {
      expect(isCanvasClipboardTarget({ ...around, activeEl: bodyEl })).toBe(true)
      expect(isCanvasClipboardTarget({ ...around, activeEl: null })).toBe(true)
    })

    it('is true when a button of the editor holds focus: the current tab, Bold, Undo', () => {
      expect(isCanvasClipboardTarget({ ...around, activeEl: tabButton })).toBe(true)
    })

    it('is false when a text field of the editor holds focus, so its own copy and paste work', () => {
      expect(isCanvasClipboardTarget({ ...around, activeEl: renameInput })).toBe(false)
      expect(isCanvasClipboardTarget({ ...around, activeEl: noteBox })).toBe(false)
    })

    it('is false for a button inside a dialog or menu, so a paste never lands behind it', () => {
      expect(isCanvasClipboardTarget({ ...around, activeEl: dialogButton })).toBe(false)
    })

    it('is false for a button outside the editor', () => {
      expect(isCanvasClipboardTarget({ ...around, activeEl: shellButton })).toBe(false)
    })

    it('is false for copy and cut when the person selected text on the page, so that text is what they copy', () => {
      const selected = { ...around, pageTextSelected: true }
      expect(isCanvasClipboardTarget({ ...selected, activeEl: bodyEl, action: 'copy' })).toBe(false)
      expect(isCanvasClipboardTarget({ ...selected, activeEl: tabButton, action: 'cut' })).toBe(
        false,
      )
    })

    it('still pastes into the grid when text on the page is selected, as the page cannot take a paste', () => {
      const selected = { ...around, pageTextSelected: true, action: 'paste' as const }
      expect(isCanvasClipboardTarget({ ...selected, activeEl: bodyEl })).toBe(true)
      expect(isCanvasClipboardTarget({ ...selected, activeEl: tabButton })).toBe(true)
      expect(isCanvasClipboardTarget({ ...selected, activeEl: renameInput })).toBe(false)
    })

    it('still gives the formula bar and an edited cell their own paste', () => {
      expect(isCanvasClipboardTarget({ ...around, activeEl: formulaEl })).toBe(false)
      expect(isCanvasClipboardTarget({ ...around, activeEl: bodyEl, editing: true })).toBe(false)
    })

    it('is false while the editor is not mounted', () => {
      expect(
        isCanvasClipboardTarget({ ...around, activeEl: bodyEl, gridWrap: null, editorRoot: null }),
      ).toBe(false)
    })
  })

  it('is false for a menu or dialog drawn inside the grid wrapper, like the split-text menu', () => {
    const menuItem = { tagName: 'DIV', closest: (q: string) => (q.includes('menu') ? {} : null) }
    const wrap = { contains: (el: unknown) => el === canvasEl || el === menuItem }
    for (const action of ['copy', 'cut', 'paste'] as const) {
      expect(
        isCanvasClipboardTarget({
          ...base,
          gridWrap: wrap,
          activeEl: menuItem,
          action,
          editing: false,
        }),
      ).toBe(false)
    }
  })

  it('does not throw when the grid wrapper is not mounted yet', () => {
    expect(
      isCanvasClipboardTarget({
        activeEl: outside,
        canvasEl: null,
        formulaEl: null,
        gridWrap: null,
        editing: false,
      }),
    ).toBe(false)
  })
})
