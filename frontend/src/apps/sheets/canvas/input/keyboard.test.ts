import { describe, expect, it, vi } from 'vitest'

import { createSelection, type SelRange } from '../selection.js'
import {
  createKeyboard,
  type Keyboard,
  type KeyboardHost,
  type KeyboardOptions,
} from './keyboard.js'

let previous: Keyboard | null = null

function setup(over: Partial<KeyboardOptions> = {}, host: KeyboardHost = {}) {
  previous?.destroy()
  document.body.innerHTML = ''
  const canvas = document.createElement('canvas')
  const editorEl = document.createElement('textarea')
  document.body.append(canvas, editorEl)
  const sel = createSelection({
    clamp: (r, c) => ({ r: Math.max(0, r), c: Math.max(0, c) }),
    totalRows: () => 100,
    totalCols: () => 26,
  })
  let keyPicking = false
  const picker = {
    target: vi.fn((): HTMLInputElement | HTMLTextAreaElement | null => null),
    isKeyPicking: () => keyPicking,
    keyStart: vi.fn(() => {
      keyPicking = true
    }),
    keyMove: vi.fn(),
    keyCommit: vi.fn(() => {
      keyPicking = false
    }),
    keyCancel: vi.fn(() => {
      keyPicking = false
    }),
  }
  const editor = { open: vi.fn() }
  const opts: KeyboardOptions = {
    canvas,
    editorElement: editorEl,
    picker,
    editor,
    sel,
    host,
    totalRows: () => 100,
    totalCols: () => 26,
    canEdit: () => true,
    rangeEditable: () => true,
    moveSel: (r, c) => sel.moveTo(r, c),
    stepSel: (r, c) => sel.moveTo(r, c),
    moveFrom: () => sel.anchor,
    extendSel: (r, c) => sel.extendTo(r, c),
    setSelRange: (range: SelRange) => sel.set(range),
    jumpEdge: () => ({ r: 9, c: 0 }),
    lastUsedCell: () => ({ r: 4, c: 2 }),
    hasValue: () => true,
    skipHiddenRow: (r) => r,
    skipHiddenCol: (c) => c,
    pageRows: () => 20,
    reveal: vi.fn(),
    onMac: () => false,
    editValue: () => '=A1+1',
    forgetCells: vi.fn(),
    render: vi.fn(),
    ...over,
  }
  const keys = createKeyboard(opts)
  previous = keys
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = canvas) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  return { keys, sel, editor, picker, opts, press, editorEl }
}

describe('moving', () => {
  it('arrows move one cell', () => {
    const h = setup()
    h.press('ArrowDown')
    h.press('ArrowRight')
    expect(h.sel.anchor).toEqual({ r: 1, c: 1 })
  })

  it('Alt+arrow leaves the selection alone, so it can switch sheets', () => {
    const h = setup()
    h.press('ArrowDown', { altKey: true })
    expect(h.sel.anchor).toEqual({ r: 0, c: 0 })
  })

  it('Cmd+Shift+PageDown / PageUp on a Mac leave the selection to the sheet switch', () => {
    const h = setup({ onMac: () => true })
    h.press('PageDown', { metaKey: true, shiftKey: true })
    expect(h.sel.range()).toMatchObject({ r0: 0, r1: 0 })
    h.press('PageUp', { metaKey: true, shiftKey: true })
    expect(h.sel.range()).toMatchObject({ r0: 0, r1: 0 })
  })

  it('arrows step over hidden rows', () => {
    const h = setup({ skipHiddenRow: (r, dr) => (r === 1 ? r + dr : r) })
    h.press('ArrowDown')
    expect(h.sel.anchor.r).toBe(2)
  })

  it('Shift+arrow extends', () => {
    const h = setup()
    h.press('ArrowDown', { shiftKey: true })
    expect(h.sel.range()).toMatchObject({ r0: 0, r1: 1 })
  })

  it('Ctrl+arrow jumps to the data edge', () => {
    const h = setup()
    h.press('ArrowDown', { ctrlKey: true })
    expect(h.sel.anchor).toEqual({ r: 9, c: 0 })
  })

  it('Ctrl+End goes to the last used cell', () => {
    const h = setup()
    h.press('End', { ctrlKey: true })
    expect(h.sel.anchor).toEqual({ r: 4, c: 2 })
  })

  it('PageDown moves a screenful', () => {
    const h = setup()
    h.press('PageDown')
    expect(h.sel.anchor.r).toBe(20)
  })

  it('Home goes to the start of the row, End to the last used column', () => {
    const h = setup()
    h.sel.moveTo(3, 5)
    h.press('End')
    expect(h.sel.anchor).toEqual({ r: 3, c: 2 })
    h.press('Home')
    expect(h.sel.anchor).toEqual({ r: 3, c: 0 })
  })

  it('Shift+Home and Shift+End extend along the row', () => {
    const h = setup()
    h.sel.moveTo(3, 5)
    h.press('Home', { shiftKey: true })
    expect(h.sel.anchor).toEqual({ r: 3, c: 5 })
    expect(h.sel.head).toEqual({ r: 3, c: 0 })
  })

  it('Ctrl+PageDown leaves the selection for the next-sheet shortcut', () => {
    const h = setup()
    const e = new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true, ctrlKey: true })
    h.opts.canvas.dispatchEvent(e)
    expect(h.sel.anchor).toEqual({ r: 0, c: 0 })
    expect(e.defaultPrevented).toBe(false)
  })

  it('Cmd+PageDown still moves a screenful on a Mac', () => {
    const h = setup()
    h.press('PageDown', { metaKey: true })
    expect(h.sel.anchor.r).toBe(20)
  })

  it.each([
    ['Alt+Shift+1 on Windows', '!', 'Digit1'],
    ['Option+Shift+7 on a Mac', '‡', 'Digit7'],
  ])('%s sets a border and does not start typing', (_, key, code) => {
    const h = setup()
    h.press(key, { code, altKey: true, shiftKey: true })
    expect(h.editor.open).not.toHaveBeenCalled()
  })

  it('Option+8 on a Mac still types its character', () => {
    const h = setup({ onMac: () => true })
    h.press('•', { code: 'Digit8', altKey: true })
    expect(h.editor.open).toHaveBeenCalledWith('•')
  })

  it.each([
    ['Alt+F', 'f', 'KeyF', false],
    ['Alt+Shift+F', 'F', 'KeyF', true],
    ['Alt+T', 't', 'KeyT', false],
  ])(
    '%s on Windows and Linux opens a menu or goes to the browser, not into the cell',
    (_, key, code, shiftKey) => {
      const h = setup()
      h.press(key, { code, altKey: true, shiftKey })
      expect(h.editor.open).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['Mac', true, 'Í'],
    ['Windows', false, 'S'],
  ])('Alt+Shift+S on %s opens the sheet tab menu instead of typing', (_, mac, key) => {
    const h = setup({ onMac: () => mac })
    h.press(key, { code: 'KeyS', altKey: true, shiftKey: true })
    expect(h.editor.open).not.toHaveBeenCalled()
  })

  it.each([
    ['å', 'KeyA'],
    ['∂', 'KeyD'],
    ['©', 'KeyG'],
    ['ß', 'KeyS'],
    ['π', 'KeyP'],
  ])('Option+letter on a Mac types %s into the cell', (char, code) => {
    const h = setup({ onMac: () => true })
    h.press(char, { code, altKey: true })
    expect(h.editor.open).toHaveBeenCalledWith(char)
  })

  it('Tab, Tab, Enter returns to the column the run started in', () => {
    const h = setup()
    h.sel.moveTo(0, 2)
    h.press('Tab')
    h.press('Tab')
    h.sel.extendTo(1, 4)
    h.press('Enter')
    expect(h.sel.anchor).toEqual({ r: 1, c: 2 })
  })
})

describe('selecting', () => {
  it('Ctrl+A selects the data, then everything', () => {
    const h = setup()
    h.press('a', { ctrlKey: true })
    expect(h.sel.range()).toMatchObject({ r0: 0, c0: 0, r1: 4, c1: 2, mode: 'cell' })
    h.press('a', { ctrlKey: true })
    expect(h.sel.range()).toMatchObject({ r1: 99, c1: 25, mode: 'all' })
  })

  it('Ctrl+A on an empty sheet selects everything at once', () => {
    const h = setup({ lastUsedCell: () => ({ r: 0, c: 0 }), hasValue: () => false })
    h.press('a', { ctrlKey: true })
    expect(h.sel.range().mode).toBe('all')
  })

  it('Shift+Space selects the row, Ctrl+Space the column', () => {
    const onSelect = vi.fn()
    const h = setup({}, { onSelect })
    h.sel.moveTo(2, 1)
    h.press(' ', { code: 'Space', shiftKey: true })
    expect(h.sel.mode).toBe('row')
    expect(onSelect).toHaveBeenLastCalledWith('3:3')
    h.press(' ', { code: 'Space', ctrlKey: true })
    expect(h.sel.mode).toBe('col')
    expect(onSelect).toHaveBeenLastCalledWith('B:B')
    expect(h.editor.open).not.toHaveBeenCalled()
  })
})

describe('editing', () => {
  it('a printable key starts typing into the cell', () => {
    const h = setup()
    h.press('7')
    expect(h.editor.open).toHaveBeenCalledWith('7')
  })

  it('plain Space types a space', () => {
    const h = setup()
    h.press(' ', { code: 'Space' })
    expect(h.editor.open).toHaveBeenCalledWith(' ')
  })

  it('Enter and F2 edit the formula', () => {
    const h = setup()
    h.press('Enter')
    h.press('F2')
    expect(h.editor.open).toHaveBeenCalledTimes(2)
    expect(h.editor.open).toHaveBeenCalledWith('=A1+1', 'edit')
  })

  it('Enter only moves for a viewer', () => {
    const h = setup({ canEdit: () => false })
    h.press('Enter')
    expect(h.editor.open).not.toHaveBeenCalled()
    expect(h.sel.anchor.r).toBe(1)
  })
})

describe('clearing', () => {
  it('Delete on one cell commits an empty value', () => {
    const onCommit = vi.fn()
    const h = setup({}, { onCommit })
    h.press('Delete')
    expect(onCommit).toHaveBeenCalledWith('A1', '')
  })

  it('Delete on a range batch-clears and forgets the cells', () => {
    const onBatchCommit = vi.fn()
    const h = setup({}, { onBatchCommit })
    h.sel.extendTo(1, 1)
    h.press('Backspace')
    expect(onBatchCommit).toHaveBeenCalledWith([
      { id: 'A1', value: '' },
      { id: 'B1', value: '' },
      { id: 'A2', value: '' },
      { id: 'B2', value: '' },
    ])
    expect(h.opts.forgetCells).toHaveBeenCalledWith(['A1', 'B1', 'A2', 'B2'])
  })

  it('a protected range is reported, not cleared', () => {
    const onCommit = vi.fn()
    const onBlockedEdit = vi.fn()
    const h = setup({ rangeEditable: () => false }, { onCommit, onBlockedEdit })
    h.press('Delete')
    expect(onBlockedEdit).toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('viewers cannot clear', () => {
    const onCommit = vi.fn()
    const h = setup({ canEdit: () => false }, { onCommit })
    h.press('Delete')
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('standard keys left out of L-86', () => {
  it('Shift+Delete cuts: the browser gets the key, the cells are not cleared', () => {
    const onCommit = vi.fn()
    const h = setup({}, { onCommit })
    const ev = new KeyboardEvent('keydown', {
      key: 'Delete',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    h.opts.canvas.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('Shift+Delete still clears on a Mac, where the browser has no Shift+Delete cut', () => {
    const onCommit = vi.fn()
    const h = setup({ onMac: () => true }, { onCommit })
    h.press('Delete', { shiftKey: true })
    expect(onCommit).toHaveBeenCalledWith('A1', '')
  })

  it('Shift+Backspace still clears', () => {
    const onCommit = vi.fn()
    const h = setup({}, { onCommit })
    h.press('Backspace', { shiftKey: true })
    expect(onCommit).toHaveBeenCalledWith('A1', '')
  })

  it('Ctrl+Insert and Shift+Insert reach the browser, which copies and pastes', () => {
    const onCommit = vi.fn()
    const h = setup({}, { onCommit })
    for (const init of [{ ctrlKey: true }, { shiftKey: true }]) {
      const ev = new KeyboardEvent('keydown', {
        key: 'Insert',
        bubbles: true,
        cancelable: true,
        ...init,
      })
      h.opts.canvas.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
    }
    expect(onCommit).not.toHaveBeenCalled()
    expect(h.editor.open).not.toHaveBeenCalled()
  })

  it('Ctrl+Backspace and Cmd+Backspace scroll back to the active cell without clearing it', () => {
    const onCommit = vi.fn()
    const h = setup({}, { onCommit })
    h.sel.moveTo(40, 7)
    h.press('Backspace', { ctrlKey: true })
    expect(h.opts.reveal).toHaveBeenLastCalledWith(40, 7)
    h.sel.moveTo(3, 2)
    h.press('Backspace', { metaKey: true })
    expect(h.opts.reveal).toHaveBeenLastCalledWith(3, 2)
    expect(onCommit).not.toHaveBeenCalled()
    expect(h.sel.anchor).toEqual({ r: 3, c: 2 })
  })
})

describe('afterEdit', () => {
  it('moves by the way the editor was left', () => {
    const h = setup()
    h.keys.afterEdit({ kind: 'tab', back: false })
    h.keys.afterEdit({ kind: 'tab', back: false })
    expect(h.sel.anchor).toEqual({ r: 0, c: 2 })
    h.keys.afterEdit({ kind: 'enter' })
    expect(h.sel.anchor).toEqual({ r: 1, c: 0 })
    h.keys.afterEdit({ kind: 'arrow', dr: 0, dc: 1 })
    expect(h.sel.anchor).toEqual({ r: 1, c: 1 })
  })

  it('a click ends the Tab run', () => {
    const h = setup()
    h.keys.afterEdit({ kind: 'tab', back: false })
    h.keys.resetTabAnchor()
    h.keys.afterEdit({ kind: 'enter' })
    expect(h.sel.anchor).toEqual({ r: 1, c: 1 })
  })
})

describe('formula bar picking', () => {
  function withBar() {
    const h = setup()
    const bar = document.createElement('textarea')
    bar.dataset.refPick = ''
    bar.value = '=SUM('
    document.body.appendChild(bar)
    h.picker.target.mockReturnValue(bar)
    return { ...h, bar }
  }

  it('arrows move the caret, not pick (#85)', () => {
    const h = withBar()
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      h.bar.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
    }
    expect(h.picker.keyStart).not.toHaveBeenCalled()
  })

  it('F2 switches the arrows to picking, F2 again back to the caret', () => {
    const h = withBar()
    h.press('F2', {}, h.bar)
    h.press('ArrowDown', {}, h.bar)
    expect(h.picker.keyStart).toHaveBeenCalledWith(h.bar, 1, 0, false)
    h.press('F2', {}, h.bar)
    expect(h.picker.keyCommit).toHaveBeenCalled()
    h.press('ArrowDown', {}, h.bar)
    expect(h.picker.keyStart).toHaveBeenCalledTimes(1)
  })

  it('Shift+F2, F2 outside a formula and F2 in a read-only bar do not switch', () => {
    const h = withBar()
    h.press('F2', { shiftKey: true }, h.bar)
    h.press('ArrowDown', {}, h.bar)
    h.bar.value = 'text'
    expect(h.press('F2', {}, h.bar)).toBe(true)
    h.bar.value = '=SUM('
    h.press('ArrowDown', {}, h.bar)
    h.bar.readOnly = true
    h.press('F2', {}, h.bar)
    h.press('ArrowDown', {}, h.bar)
    expect(h.picker.keyStart).not.toHaveBeenCalled()
  })

  it('a click in the bar or leaving it goes back to the caret', () => {
    const h = withBar()
    h.press('F2', {}, h.bar)
    h.bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    h.press('ArrowDown', {}, h.bar)
    h.press('F2', {}, h.bar)
    h.bar.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    h.press('ArrowDown', {}, h.bar)
    expect(h.picker.keyStart).not.toHaveBeenCalled()
  })

  it('a click in the bar mid-pick keeps the reference and ends the pick', () => {
    const h = withBar()
    h.press('F2', {}, h.bar)
    h.press('ArrowDown', {}, h.bar)
    h.bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(h.picker.keyCommit).toHaveBeenCalled()
    h.press('ArrowDown', {}, h.bar)
    expect(h.picker.keyMove).not.toHaveBeenCalled()
  })

  it('in pick mode an arrow starts a pick, the next moves it', () => {
    const h = setup()
    const bar = document.createElement('input')
    bar.value = '=SUM('
    document.body.appendChild(bar)
    h.picker.target.mockReturnValue(bar)
    h.press('F2', {}, bar)
    h.press('ArrowDown', {}, bar)
    expect(h.picker.keyStart).toHaveBeenCalledWith(bar, 1, 0, false)
    h.press('ArrowRight', { shiftKey: true }, bar)
    expect(h.picker.keyMove).toHaveBeenCalledWith(0, 1, true, false)
    h.press('+', {}, bar)
    expect(h.picker.keyCommit).toHaveBeenCalled()
  })

  it('ignores the in-cell editor, which picks for itself', () => {
    const h = setup()
    h.picker.target.mockReturnValue(document.createElement('input'))
    h.press('ArrowDown', {}, h.editorEl)
    expect(h.picker.keyStart).not.toHaveBeenCalled()
  })

  it('F4 in the formula bar toggles $ on the reference at the caret', () => {
    const h = setup()
    const bar = document.createElement('textarea')
    bar.dataset.refPick = ''
    bar.value = '=SUM(A1:B2)'
    document.body.appendChild(bar)
    bar.setSelectionRange(10, 10)
    const ev = new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true })
    bar.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(bar.value).toBe('=SUM($A$1:$B$2)')
    expect(bar.selectionStart).toBe(14)
    h.keys.destroy()
  })

  it('F4 in another input holding a formula (rule or validation box) does nothing', () => {
    const h = setup()
    for (const box of [document.createElement('input'), document.createElement('textarea')]) {
      box.value = '=A1>5'
      document.body.appendChild(box)
      box.setSelectionRange(3, 3)
      const ev = new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true })
      box.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
      expect(box.value).toBe('=A1>5')
    }
    h.keys.destroy()
  })

  it('F4 in a read-only bar or outside a formula does nothing', () => {
    const h = setup()
    const bar = document.createElement('textarea')
    bar.dataset.refPick = ''
    document.body.appendChild(bar)
    for (const [value, readOnly] of [
      ['=A1', true],
      ['A1', false],
    ] as const) {
      bar.value = value
      bar.readOnly = readOnly
      bar.setSelectionRange(value.length, value.length)
      bar.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true }),
      )
      expect(bar.value).toBe(value)
    }
    h.keys.destroy()
  })

  it('leaves Home and End to the caret', () => {
    const h = setup()
    const bar = document.createElement('input')
    document.body.appendChild(bar)
    h.picker.target.mockReturnValue(bar)
    h.press('Home', {}, bar)
    expect(h.picker.keyStart).not.toHaveBeenCalled()
    h.keys.destroy()
  })
})

describe('opening a link from the keyboard', () => {
  const url = 'https://example.com/a'
  const link = (r: number, c: number) => (r === 0 && c === 0 ? url : undefined)

  it.each([
    ['Alt+Enter', false],
    ['Option+Enter', true],
  ])('%s opens the link of the active cell', (_label, mac) => {
    const onHyperlinkClick = vi.fn()
    const h = setup({ hyperlinkAt: link, onMac: () => mac }, { onHyperlinkClick })
    h.sel.moveTo(0, 0)
    const notPrevented = h.press('Enter', { altKey: true })
    expect(onHyperlinkClick).toHaveBeenCalledWith(url)
    expect(notPrevented).toBe(false)
    expect(h.sel.anchor).toEqual({ r: 0, c: 0 })
    expect(h.editor.open).not.toHaveBeenCalled()
  })

  it('moves as before on a cell with no link', () => {
    const onHyperlinkClick = vi.fn()
    const h = setup({ hyperlinkAt: link }, { onHyperlinkClick })
    h.sel.moveTo(2, 2)
    h.press('Enter', { altKey: true })
    expect(onHyperlinkClick).not.toHaveBeenCalled()
  })

  it('leaves plain Enter on a link cell to start editing', () => {
    const onHyperlinkClick = vi.fn()
    const h = setup({ hyperlinkAt: link }, { onHyperlinkClick })
    h.sel.moveTo(0, 0)
    h.press('Enter')
    expect(onHyperlinkClick).not.toHaveBeenCalled()
    expect(h.editor.open).toHaveBeenCalled()
  })

  it('opens the link on a Mac even when the browser reports AltGraph for Option', () => {
    const onHyperlinkClick = vi.fn()
    const h = setup({ hyperlinkAt: link, onMac: () => true }, { onHyperlinkClick })
    h.sel.moveTo(0, 0)
    h.press('Enter', { altKey: true, modifierAltGraph: true })
    expect(onHyperlinkClick).toHaveBeenCalledWith(url)
  })

  it('ignores AltGr+Enter', () => {
    const onHyperlinkClick = vi.fn()
    const h = setup({ hyperlinkAt: link }, { onHyperlinkClick })
    h.sel.moveTo(0, 0)
    h.press('Enter', { altKey: true, ctrlKey: true, modifierAltGraph: true })
    expect(onHyperlinkClick).not.toHaveBeenCalled()
  })
})
