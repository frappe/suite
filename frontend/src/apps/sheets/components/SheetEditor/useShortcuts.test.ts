import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { openAreaShortcuts } from '@/platform/shortcuts'

import { useShortcuts } from './useShortcuts.js'

const { registered } = vi.hoisted(() => ({ registered: [] }))
vi.mock('frappe-ui', () => ({
  useKeyboardShortcut: (configs) =>
    registered.push(...(Array.isArray(configs) ? configs : [configs])),
}))

const realDocument = globalThis.document

function stubActiveElement(tagName = 'DIV') {
  Object.defineProperty(global, 'document', {
    value: { activeElement: { tagName, value: '' } },
    writable: true,
    configurable: true,
  })
}

function makeActions(overrides = {}) {
  return {
    formulaInputEl: () => null,
    undo: vi.fn(),
    redo: vi.fn(),
    onSave: vi.fn(),
    toggleFmt: vi.fn(),
    repeatLast: vi.fn(),
    toggleShowFormulas: vi.fn(),
    showFindReplace: ref(false),
    openHyperlinkDialog: vi.fn(),
    openCommentPanel: vi.fn(),
    openQuickFilterForActive: vi.fn(),
    contextMenu: { open: false },
    tabMenu: { open: false },
    commentPanel: { open: false },
    dropdownPanel: { open: false },
    splitText: { open: false },
    revertSplitPreview: vi.fn(),
    closeSplit: vi.fn(),
    clipboard: { hasData: vi.fn(() => false), clear: vi.fn() },
    clipboardHas: ref(false),
    setMarchingAnts: vi.fn(),
    fillDown: vi.fn(),
    fillRight: vi.fn(),
    runSmartFill: vi.fn(),
    insertRowsCols: vi.fn(),
    deleteRowsCols: vi.fn(),
    applyNumberFormat: vi.fn(),
    pasteValues: vi.fn(),
    clearFormatting: vi.fn(),
    hideRows: vi.fn(),
    hideCols: vi.fn(),
    enterText: vi.fn(),
    shortcutsOpen: ref(false),
    focusNameBox: vi.fn(),
    readOnly: () => false,
    ...overrides,
  }
}

function key(opts = {}) {
  return {
    key: '',
    code: '',
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: vi.fn(),
    ...opts,
  }
}

function find(combo) {
  const keyName =
    {
      ' ': 'Space',
      '=': 'Equal',
      '-': 'Minus',
      '0': 'Digit0',
    }[combo.key] ?? (combo.key.length === 1 ? combo.key.toUpperCase() : combo.key)
  const parts = []
  if (combo.ctrl) parts.push('Mod')
  if (combo.alt) parts.push('Alt')
  if (combo.shift) parts.push('Shift')
  parts.push(keyName)
  return registered.find((c) => c.combo === parts.join('+') && typeof c.handler === 'function')
}
function fire(combo) {
  find(combo)?.handler?.(new KeyboardEvent('keydown', { key: combo.key }))
}

beforeEach(() => {
  registered.length = 0
  stubActiveElement('DIV')
})

describe('registered shortcuts', () => {
  it('Mod+Z registers undo', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'z', ctrl: true })
    expect(a.undo).toHaveBeenCalled()
  })
  it('Mod+Y and Mod+Shift+Z register redo', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'y', ctrl: true })
    fire({ key: 'z', ctrl: true, shift: true })
    expect(a.redo).toHaveBeenCalledTimes(2)
  })
  it('Mod+B registers bold', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'b', ctrl: true })
    expect(a.toggleFmt).toHaveBeenCalledWith('bold')
  })
  it('Mod+Shift+X registers strikethrough', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'x', ctrl: true, shift: true })
    expect(a.toggleFmt).toHaveBeenCalledWith('strikethrough')
  })
  it('F4 registers repeat', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'F4' })
    expect(a.repeatLast).toHaveBeenCalled()
  })
  it('Mod+S registers save', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 's', ctrl: true })
    expect(a.onSave).toHaveBeenCalled()
  })
  it('Mod+G goes to the Name box', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'g', ctrl: true })
    expect(a.focusNameBox).toHaveBeenCalled()
  })
  it('Mod+F opens find/replace', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'f', ctrl: true })
    expect(a.showFindReplace.value).toBe(true)
  })
  it('Mod+H opens find/replace too', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'h', ctrl: true })
    expect(a.showFindReplace.value).toBe(true)
  })
  it('leaves Mod+= / Mod+- / Mod+0 to the browser', () => {
    useShortcuts(makeActions())
    for (const key of ['=', '+', '-', '0']) {
      expect(find({ key, ctrl: true }), key).toBeUndefined()
    }
    for (const key of ['-', '0']) {
      expect(find({ key, ctrl: true, shift: true }), key).toBeUndefined()
    }
  })
  it('Mod+L / Shift+F2 / Alt+ArrowDown register nav-edits', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'l', ctrl: true })
    expect(a.openHyperlinkDialog).toHaveBeenCalled()
    fire({ key: 'F2', shift: true })
    expect(a.openCommentPanel).toHaveBeenCalled()
    fire({ key: 'ArrowDown', alt: true })
    expect(a.openQuickFilterForActive).toHaveBeenCalled()
  })
  it('Mod+D / Mod+R / Mod+E register fill + smart-fill', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'd', ctrl: true })
    expect(a.fillDown).toHaveBeenCalled()
    fire({ key: 'r', ctrl: true })
    expect(a.fillRight).toHaveBeenCalled()
    fire({ key: 'e', ctrl: true })
    expect(a.runSmartFill).toHaveBeenCalled()
  })
  it('Mod+Shift+V registers paste-values', () => {
    const a = makeActions()
    useShortcuts(a)
    fire({ key: 'v', ctrl: true, shift: true })
    expect(a.pasteValues).toHaveBeenCalled()
  })
})

const handlerOf = (combo) => registered.find((c) => c.combo === combo && c.handler)

describe('Excel and Google Sheets shortcuts', () => {
  it.each([
    ['Mod+Shift+Equal', '+', 'insertRowsCols'],
    ['Mod+Backslash', '\\', 'clearFormatting'],
    ['Mod+Alt+Digit9', '9', 'hideRows'],
    ['Mod+Alt+Digit0', '0', 'hideCols'],
  ])('%s (%s) runs %s, and only where the sheet can be edited', (combo, typed, action) => {
    let readOnly = false
    const a = makeActions({ readOnly: () => readOnly })
    useShortcuts(a)

    handlerOf(combo).handler(key({ key: typed }))

    expect(a[action]).toHaveBeenCalledTimes(1)
    expect(handlerOf(combo).enabled()).toBe(true)
    readOnly = true
    expect(handlerOf(combo).enabled()).toBe(false)
  })

  it('Mod+; enters today’s date and Mod+Shift+; the time, as the clock on the wall has them', () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 5, 9, 7, 30) })
    const a = makeActions()
    useShortcuts(a)

    handlerOf('Mod+Semicolon').handler(key({ key: ';' }))
    handlerOf('Mod+Shift+Semicolon').handler(key({ key: ':' }))
    vi.useRealTimers()

    expect(a.enterText.mock.calls).toEqual([['2026-01-05'], ['09:07']])
  })
})

describe('the shortcuts panel', () => {
  it('opens with Mod+/, also while typing and for a viewer', () => {
    const a = makeActions({ readOnly: () => true })
    useShortcuts(a)

    const config = handlerOf('Mod+Slash')
    config.handler(key({ key: '/' }))

    expect(a.shortcutsOpen.value).toBe(true)
    expect(config.allowInInput).toBe(true)
    expect(config.enabled).toBeUndefined()
  })

  it('opens from the suite’s own Keyboard shortcuts items', () => {
    const a = makeActions()
    useShortcuts(a)

    openAreaShortcuts()

    expect(a.shortcutsOpen.value).toBe(true)
  })

  it('opens with ? outside the grid, never with a ? typed into a cell', () => {
    const a = makeActions()
    useShortcuts(a)
    const { handler, preventDefault } = handlerOf('Shift+Slash')

    expect(preventDefault).toBe(false)
    handler({ defaultPrevented: true })
    expect(a.shortcutsOpen.value).toBe(false)
    handler({ defaultPrevented: false, preventDefault: vi.fn() })
    expect(a.shortcutsOpen.value).toBe(true)
  })

  it('does not list ? while it is open', () => {
    const a = makeActions()
    useShortcuts(a)

    a.shortcutsOpen.value = true

    expect(handlerOf('Shift+Slash').enabled()).toBe(false)
  })
})

describe('read-only gating', () => {
  it('mutating shortcuts are disabled when read-only', () => {
    const a = makeActions({ readOnly: () => true })
    useShortcuts(a)
    expect(find({ key: 'z', ctrl: true }).enabled()).toBe(false)
    expect(find({ key: 'b', ctrl: true }).enabled()).toBe(false)
  })
  it('view shortcuts stay enabled when read-only', () => {
    const a = makeActions({ readOnly: () => true })
    useShortcuts(a)
    expect(find({ key: 's', ctrl: true }).enabled).toBeUndefined()
  })
})

describe('e.code shortcuts (onGlobalKey)', () => {
  it('Mod+Alt+Equal inserts rows/cols', () => {
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ code: 'Equal', metaKey: true, altKey: true }))
    expect(a.insertRowsCols).toHaveBeenCalled()
  })
  it('Mod+Alt+Minus deletes rows/cols', () => {
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ code: 'Minus', metaKey: true, altKey: true }))
    expect(a.deleteRowsCols).toHaveBeenCalled()
  })
  it('Mod+Shift+Digit1 applies number format', () => {
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ code: 'Digit1', metaKey: true, shiftKey: true }))
    expect(a.applyNumberFormat).toHaveBeenCalledWith('number')
  })
  it('Mod+Shift+Digit4 applies currency format', () => {
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ code: 'Digit4', metaKey: true, shiftKey: true }))
    expect(a.applyNumberFormat).toHaveBeenCalledWith('currency:USD:2')
  })
  it('e.code shortcuts are inert when read-only', () => {
    const a = makeActions({ readOnly: () => true })
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ code: 'Equal', metaKey: true, altKey: true }))
    expect(a.insertRowsCols).not.toHaveBeenCalled()
  })
})

describe('escape cascade (onGlobalKey)', () => {
  it('Escape closes the cell menu before anything else', () => {
    const a = makeActions()
    a.contextMenu.open = true
    a.commentPanel.open = true
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'Escape' }))
    expect(a.contextMenu.open).toBe(false)
    expect(a.commentPanel.open).toBe(true)
  })
  it('Escape closes the sheet tab menu', () => {
    const a = makeActions()
    a.tabMenu.open = true
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'Escape' }))
    expect(a.tabMenu.open).toBe(false)
  })
  it('Escape closes commentPanel when open', () => {
    const a = makeActions()
    a.commentPanel.open = true
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'Escape' }))
    expect(a.commentPanel.open).toBe(false)
  })
  it('Escape closes dropdownPanel when open', () => {
    const a = makeActions()
    a.dropdownPanel.open = true
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'Escape' }))
    expect(a.dropdownPanel.open).toBe(false)
  })
  it('Escape after a copy hides the marching ants and keeps the copy', () => {
    const a = makeActions({
      clipboard: { hasData: vi.fn(() => true), getMode: () => 'copy', clear: vi.fn() },
    })
    a.clipboardHas.value = true
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'Escape' }))
    expect(a.clipboard.clear).not.toHaveBeenCalled()
    expect(a.clipboardHas.value).toBe(true)
    expect(a.setMarchingAnts).toHaveBeenCalledWith(null)
  })
  it('Escape after a cut cancels the cut', () => {
    const a = makeActions({
      clipboard: { hasData: vi.fn(() => true), getMode: () => 'cut', clear: vi.fn() },
    })
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'Escape' }))
    expect(a.clipboard.clear).toHaveBeenCalled()
    expect(a.setMarchingAnts).toHaveBeenCalledWith(null)
  })
})

describe('Mod+K on the grid', () => {
  beforeEach(() => {
    Object.defineProperty(global, 'document', {
      value: realDocument,
      writable: true,
      configurable: true,
    })
  })

  function gridWith(a) {
    const { onGridKey } = useShortcuts(a)
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    canvas.addEventListener('keydown', onGridKey)
    const suiteSearch = vi.fn()
    document.addEventListener('keydown', suiteSearch)
    const press = (init) => {
      const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      canvas.dispatchEvent(e)
      return e
    }
    const done = () => {
      document.removeEventListener('keydown', suiteSearch)
      canvas.remove()
    }
    return { press, suiteSearch, done }
  }

  it.each([
    ['Ctrl+K', { key: 'k', code: 'KeyK', ctrlKey: true }],
    ['Cmd+K', { key: 'k', code: 'KeyK', metaKey: true }],
  ])('%s opens the link dialog, and Suite search never sees it', (_, init) => {
    const a = makeActions()
    const g = gridWith(a)
    const e = g.press(init)
    expect(a.openHyperlinkDialog).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(true)
    expect(g.suiteSearch).not.toHaveBeenCalled()
    g.done()
  })

  it.each([
    ['a plain k', { key: 'k', code: 'KeyK' }],
    ['Ctrl+Shift+K', { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true }],
    ['Ctrl+Alt+K', { key: 'k', code: 'KeyK', ctrlKey: true, altKey: true }],
    ['Ctrl+L', { key: 'l', code: 'KeyL', ctrlKey: true }],
  ])('leaves %s alone', (_, init) => {
    const a = makeActions()
    const g = gridWith(a)
    g.press(init)
    expect(a.openHyperlinkDialog).not.toHaveBeenCalled()
    expect(g.suiteSearch).toHaveBeenCalledTimes(1)
    g.done()
  })

  it('on a read-only sheet leaves Ctrl+K to Suite search', () => {
    const a = makeActions({ readOnly: () => true })
    const g = gridWith(a)
    g.press({ key: 'k', code: 'KeyK', ctrlKey: true })
    expect(a.openHyperlinkDialog).not.toHaveBeenCalled()
    expect(g.suiteSearch).toHaveBeenCalledTimes(1)
    g.done()
  })

  it('adds no Mod+K to the shared shortcut list, so Suite search keeps it everywhere else', () => {
    useShortcuts(makeActions())
    expect(registered.some((c) => c.combo === 'Mod+K')).toBe(false)
  })
})
