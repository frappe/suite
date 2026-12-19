import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import { _resetKeyboardShortcutWarnings as resetComboCache } from '../../../../../../node_modules/frappe-ui/src/utils/keyboardShortcutCombo'
import { createGrid } from '../../canvas/index.js'
import { createMockCtx } from '../../canvas/painters/test-utils.js'
import type { Grid } from '../../canvas/types.js'
import { borderFrom, drawBorders, type BorderPreset } from '../../engine/borders.js'
import { fontSizeOps } from '../../engine/font-size.js'
import { createFormatsEngine } from '../../engine/formats.js'
import { cellEditPlace } from './cellEditTools'
import { useShortcuts } from './useShortcuts.js'
import { useToolbar } from './useToolbar.js'

vi.mock('frappe-ui', async () => ({
  useKeyboardShortcut: (
    await import('../../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')
  ).useKeyboardShortcut,
}))

const SHEET = 'Sheet1'
let app: ReturnType<typeof createApp>
let grid: Grid
let formats: ReturnType<typeof createFormatsEngine>
let toolbar: ReturnType<typeof useToolbar>
let committed: [string, string][]
let parent: HTMLElement
let onGlobalKey: (e: KeyboardEvent) => void

beforeEach(() => {
  document.body.innerHTML = ''
  committed = []
  formats = createFormatsEngine()
  parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  grid = createGrid(canvas, {
    cells: { getStyle: (id: string) => formats.get(id, SHEET) },
    host: {
      canEdit: () => true,
      onCommit: (id: string, value: string) => committed.push([id, value]),
      cellEditPlace,
    },
  })
  grid.resize(800, 600)
  toolbar = useToolbar({
    currentSheet: { value: SHEET },
    formats,
    getGrid: () => grid,
    history: { pushOp: vi.fn() },
    selectionIds: () => [grid.getActiveCell()],
    syncFlags: vi.fn(),
  })
  const noMerge = { getMasterInfo: () => null, resolveId: (id: string) => id }
  const applyBorder = (preset: BorderPreset) =>
    drawBorders(formats, noMerge, SHEET, grid.getSelection(), preset, borderFrom('thin', ''))
  const setup = () => {
    ;({ onGlobalKey } = useShortcuts({
      toggleFmt: toolbar.toggleFmt,
      setAlign: toolbar.setAlign,
      clearFormatting: toolbar.clearFormatting,
      applyBorder,
      applyNumberFormat: toolbar.setNumberFormat,
      cellEditorEl: () => grid.editorElement,
      shortcutsOpen: ref(false),
      contextMenu: { open: false },
      tabMenu: { open: false },
      commentPanel: { open: false },
      dropdownPanel: { open: false },
      splitText: { open: false },
      clipboard: { hasData: () => false },
    }))
    return () => h('div')
  }
  app = createApp(defineComponent({ setup }))
  app.mount(document.createElement('div'))
  window.addEventListener('keydown', onGlobalKey)
  canvas.focus()
})

afterEach(() => {
  window.removeEventListener('keydown', onGlobalKey)
  grid.destroy()
  app.unmount()
  vi.restoreAllMocks()
  resetComboCache()
})

const focused = () => requireTestElement(document.activeElement, HTMLTextAreaElement)

function type(text: string) {
  const el = focused()
  el.value += text
  el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }))
}

function press(key: string, mod: { ctrlKey?: boolean; metaKey?: boolean } = { ctrlKey: true }) {
  const event = new KeyboardEvent('keydown', {
    key,
    code: 'Key' + key.toUpperCase(),
    bubbles: true,
    cancelable: true,
    ...mod,
  })
  focused().dispatchEvent(event)
  return event
}

function enter() {
  focused().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}

describe('Ctrl/Cmd+B, I and U while typing in a cell', () => {
  it.each([
    ['b', 'bold'],
    ['i', 'italic'],
    ['u', 'underline'],
  ])('Ctrl+%s styles the whole cell and keeps the typed text', (key, style) => {
    type('hello')
    const event = press(key)

    expect(event.defaultPrevented).toBe(true)
    expect(grid.isEditing()).toBe(true)
    expect(focused().value).toBe('hello')

    enter()
    expect(committed).toEqual([['A1', 'hello']])
    expect(formats.get('A1', SHEET)[style]).toBe(true)
  })

  it('works with Cmd on a Mac', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    resetComboCache()
    type('hi')
    press('b', { metaKey: true })
    enter()
    expect(formats.get('A1', SHEET).bold).toBe(true)
  })

  it('turns the style back off when pressed again', () => {
    type('x')
    press('b')
    press('b')
    enter()
    expect(formats.get('A1', SHEET).bold).toBeFalsy()
  })

  it('shows the style in the editor before the commit', () => {
    type('x')
    press('b')
    expect(Number(focused().style.fontWeight)).toBeGreaterThanOrEqual(600)
    press('i')
    expect(focused().style.fontStyle).toBe('italic')
    press('u')
    expect(focused().style.textDecoration).toContain('underline')
  })

  it('keeps the caret where it was', () => {
    type('hello')
    focused().setSelectionRange(1, 3)
    press('b')
    expect([focused().selectionStart, focused().selectionEnd]).toEqual([1, 3])
  })

  it("lets the toolbar's Bold style the cell without closing the editor", () => {
    type('hello')
    focused().setSelectionRange(2, 4)
    const editor = focused()
    toolbar.toggleFmt('bold')
    expect(grid.isEditing()).toBe(true)
    expect(focused()).toBe(editor)
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 4])
    expect(Number(editor.style.fontWeight)).toBeGreaterThanOrEqual(600)
    enter()
    expect(committed).toEqual([['A1', 'hello']])
    expect(formats.get('A1', SHEET).bold).toBe(true)
  })

  it('leaves Ctrl+B in other text fields alone', () => {
    const other = document.createElement('textarea')
    document.body.appendChild(other)
    other.focus()
    const event = new KeyboardEvent('keydown', {
      key: 'b',
      code: 'KeyB',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    other.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(formats.get('A1', SHEET).bold).toBeFalsy()
  })
})

function key(init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  focused().dispatchEvent(event)
  return event
}

function keepsTheEdit(act: () => void) {
  type('hello')
  const editor = focused()
  act()
  expect(grid.isEditing()).toBe(true)
  expect(focused()).toBe(editor)
  expect(editor.value).toBe('hello')
}

describe('other formatting keys while typing in a cell (L-92)', () => {
  it.each([
    ['Ctrl+Shift+X', { key: 'X', code: 'KeyX', ctrlKey: true, shiftKey: true }, 'strikethrough'],
    ['Alt+Shift+5', { key: '%', code: 'Digit5', altKey: true, shiftKey: true }, 'strikethrough'],
    ['Ctrl+2', { key: '2', code: 'Digit2', ctrlKey: true }, 'bold'],
    ['Ctrl+3', { key: '3', code: 'Digit3', ctrlKey: true }, 'italic'],
    ['Ctrl+4', { key: '4', code: 'Digit4', ctrlKey: true }, 'underline'],
    ['Ctrl+5', { key: '5', code: 'Digit5', ctrlKey: true }, 'strikethrough'],
  ] as const)('%s styles the whole cell and keeps the typed text', (_, init, style) => {
    let event: KeyboardEvent | undefined
    keepsTheEdit(() => (event = key(init)))
    expect(event?.defaultPrevented).toBe(true)
    enter()
    expect(committed).toEqual([['A1', 'hello']])
    expect(formats.get('A1', SHEET)[style]).toBe(true)
  })

  it.each([
    ['L', 'left'],
    ['E', 'center'],
    ['R', 'right'],
  ])('Ctrl+Shift+%s aligns the cell', (letter, align) => {
    keepsTheEdit(() => key({ key: letter, code: `Key${letter}`, ctrlKey: true, shiftKey: true }))
    enter()
    expect(formats.get('A1', SHEET).align).toBe(align)
  })

  it('Ctrl+\\ clears the formatting of the cell', async () => {
    formats.set('A1', { bold: true }, SHEET)
    keepsTheEdit(() => key({ key: '\\', code: 'Backslash', ctrlKey: true }))
    await vi.waitFor(() => expect(formats.get('A1', SHEET).bold).toBeFalsy())
    expect(grid.isEditing()).toBe(true)
  })

  it('applies a border and a number format, kept after the commit', async () => {
    keepsTheEdit(() => {
      key({ key: '!', code: 'Digit1', altKey: true, shiftKey: true })
      key({ key: '%', code: 'Digit5', ctrlKey: true, shiftKey: true })
    })
    await vi.waitFor(() => expect(formats.get('A1', SHEET).numberFormat).toBe('percentage'))
    expect(grid.isEditing()).toBe(true)
    enter()
    expect(committed).toEqual([['A1', 'hello']])
    expect(formats.get('A1', SHEET)).toMatchObject({
      numberFormat: 'percentage',
      borderTop: { style: 'thin' },
    })
  })

  it('Ctrl+Shift+- takes the borders off', () => {
    formats.set('A1', { borderTop: { style: 'thin' } }, SHEET)
    keepsTheEdit(() => key({ key: '_', code: 'Minus', ctrlKey: true, shiftKey: true }))
    enter()
    expect(formats.get('A1', SHEET).borderTop).toBeFalsy()
  })

  it('lets Option+Shift+5 type its character on a Mac', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    resetComboCache()
    type('x')
    const event = key({ key: 'ﬁ', code: 'Digit5', altKey: true, shiftKey: true })
    expect(event.defaultPrevented).toBe(false)
    expect(formats.get('A1', SHEET).strikethrough).toBeFalsy()
  })
})

describe('toolbar actions while typing in a cell (L-92)', () => {
  it.each([
    ['font', () => toolbar.setFontFamily('serif'), { fontFamily: 'serif' }],
    [
      'font size',
      () =>
        toolbar.formatOp(
          'setFontSize',
          [20],
          fontSizeOps(formats, () => 20),
        ),
      { fontSize: 20 },
    ],
    ['fill colour', () => toolbar.setColor('bg', '#ffeeaa'), { bg: '#ffeeaa' }],
    ['text colour', () => toolbar.setColor('color', '#ff0000'), { color: '#ff0000' }],
    ['alignment', () => toolbar.setAlign('right'), { align: 'right' }],
    [
      'number format',
      () => toolbar.setNumberFormat('currency:USD:2'),
      { numberFormat: 'currency:USD:2' },
    ],
  ] as const)(
    '%s styles the cell, and the commit keeps the style and the text',
    async (_, act, look) => {
      keepsTheEdit(act)
      await vi.waitFor(() => expect(formats.get('A1', SHEET)).toMatchObject(look))
      expect(grid.isEditing()).toBe(true)
      enter()
      expect(committed).toEqual([['A1', 'hello']])
      expect(formats.get('A1', SHEET)).toMatchObject(look)
    },
  )
})

describe('toolbar menus and pickers while typing in a cell (L-92)', () => {
  let trigger: HTMLButtonElement
  let sizeField: HTMLInputElement

  beforeEach(() => {
    const tools = document.createElement('div')
    tools.setAttribute('data-cell-edit-tools', 'on')
    trigger = document.createElement('button')
    sizeField = document.createElement('input')
    tools.append(trigger, sizeField)
    document.body.append(tools)
  })

  function popup() {
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-reka-popper-content-wrapper', '')
    const item = document.createElement('button')
    wrapper.append(item)
    document.body.append(wrapper)
    return item
  }
  const pointerDown = (el: Element) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }))

  it('keeps the edit open while a picker has focus, then gives it back with the caret', () => {
    type('hello')
    const editor = focused()
    editor.setSelectionRange(1, 3)
    pointerDown(trigger)
    const item = popup()
    item.focus()
    expect(grid.isEditing()).toBe(true)

    pointerDown(item)
    toolbar.setColor('color', '#ff0000')
    trigger.focus()
    expect(document.activeElement).toBe(editor)
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([1, 3])

    enter()
    expect(committed).toEqual([['A1', 'hello']])
    expect(formats.get('A1', SHEET).color).toBe('#ff0000')
  })

  it('gives the edit focus back when a closing picker leaves focus on nothing', async () => {
    type('hi')
    const editor = focused()
    pointerDown(trigger)
    const item = popup()
    item.focus()
    item.blur()
    await vi.waitFor(() => expect(document.activeElement).toBe(editor))
    expect(grid.isEditing()).toBe(true)
  })

  it('keeps the edit open while the font size field is typed in', async () => {
    type('hi')
    const editor = focused()
    pointerDown(sizeField)
    sizeField.focus()
    expect(grid.isEditing()).toBe(true)
    expect(document.activeElement).toBe(sizeField)
    sizeField.blur()
    await vi.waitFor(() => expect(document.activeElement).toBe(editor))
  })

  it('ends the edit when focus then leaves the tools', () => {
    type('hi')
    pointerDown(trigger)
    popup().focus()
    const formulaBar = document.createElement('input')
    document.body.append(formulaBar)
    formulaBar.focus()
    expect(grid.isEditing()).toBe(false)
    expect(committed).toEqual([['A1', 'hi']])
  })

  it('ends the edit from a popup row marked as not a format tool', () => {
    type('hi')
    pointerDown(trigger)
    const item = popup()
    item.focus()
    const row = document.createElement('div')
    row.setAttribute('data-cell-edit-tools', 'off')
    const link = document.createElement('button')
    row.append(link)
    item.parentElement!.append(row)
    pointerDown(link)
    link.focus()
    expect(grid.isEditing()).toBe(false)
    expect(committed).toEqual([['A1', 'hi']])
  })

  it('still ends the edit when a menu outside the tools takes focus', () => {
    type('hi')
    const menuBar = document.createElement('button')
    document.body.append(menuBar)
    pointerDown(menuBar)
    popup().focus()
    expect(grid.isEditing()).toBe(false)
    expect(committed).toEqual([['A1', 'hi']])
  })
})
