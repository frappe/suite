import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import { _resetKeyboardShortcutWarnings as resetComboCache } from '../../../../../../node_modules/frappe-ui/src/utils/keyboardShortcutCombo'
import { createGrid } from '../../canvas/index.js'
import { createMockCtx } from '../../canvas/painters/test-utils.js'
import type { Grid } from '../../canvas/types.js'
import { createFormatsEngine } from '../../engine/formats.js'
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
  const setup = () => {
    useShortcuts({
      toggleFmt: toolbar.toggleFmt,
      cellEditorEl: () => grid.editorElement,
      shortcutsOpen: ref(false),
    })
    return () => h('div')
  }
  app = createApp(defineComponent({ setup }))
  app.mount(document.createElement('div'))
  canvas.focus()
})

afterEach(() => {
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
