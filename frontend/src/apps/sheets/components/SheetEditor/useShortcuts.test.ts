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
    setAlign: vi.fn(),
    applyBorder: vi.fn(),
    unhideRows: vi.fn(),
    unhideCols: vi.fn(),
    pasteFormats: vi.fn(),
    switchSheetBy: vi.fn(),
    addSheet: vi.fn(),
    print: vi.fn(),
    insertChart: vi.fn(),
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

describe('a sheet shown in a call', () => {
  it('leaves its shortcuts to the call until someone works in the sheet', () => {
    let owns = false
    useShortcuts(makeActions({ ownsKeyboard: () => owns }))
    const undo = find({ key: 'z', ctrl: true })
    expect(undo.enabled?.()).toBe(false)
    owns = true
    expect(undo.enabled?.()).toBe(true)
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

  it('lists Mod+K only while the panel is open, so Suite search keeps it everywhere else', () => {
    useShortcuts(makeActions())
    const live = registered.filter((c) => c.combo === 'Mod+K' && (c.enabled?.() ?? true))
    expect(live).toEqual([])
  })
})

describe('standard Google Sheets shortcuts', () => {
  it.each([
    ['Mod+Shift+L', 'l', 'setAlign', ['left']],
    ['Mod+Shift+E', 'e', 'setAlign', ['center']],
    ['Mod+Shift+R', 'r', 'setAlign', ['right']],
    ['Alt+Shift+Digit1', '!', 'applyBorder', ['top']],
    ['Alt+Shift+Digit2', '@', 'applyBorder', ['right']],
    ['Alt+Shift+Digit3', '#', 'applyBorder', ['bottom']],
    ['Alt+Shift+Digit4', '$', 'applyBorder', ['left']],
    ['Alt+Shift+Digit6', '^', 'applyBorder', ['none']],
    ['Alt+Shift+Digit7', '&', 'applyBorder', ['outside']],
    ['Mod+Shift+Digit7', '&', 'applyBorder', ['outside']],
    ['Alt+Shift+Digit5', '%', 'toggleFmt', ['strikethrough']],
    ['Shift+F11', 'F11', 'addSheet', []],
    ['Alt+F1', 'F1', 'insertChart', []],
    ['Ctrl+Shift+PageDown', 'PageDown', 'switchSheetBy', [1]],
    ['Ctrl+Shift+PageUp', 'PageUp', 'switchSheetBy', [-1]],
  ])('%s runs %s, and only where the sheet can be edited', (combo, typed, action, args) => {
    let readOnly = false
    const a = makeActions({ readOnly: () => readOnly })
    useShortcuts(a)
    const config = handlerOf(combo)

    config.handler(key({ key: typed }))

    expect(a[action]).toHaveBeenCalledWith(...args)
    if (config.allowInInput) {
      config.handler(key({ key: typed, target: { tagName: 'INPUT' } }))
      expect(a[action]).toHaveBeenCalledTimes(1)
    }
    readOnly = true
    if (action !== 'switchSheetBy') expect(config.enabled()).toBe(false)
  })

  it.each([
    ['Mod+Shift+H', 'h', 'find and replace'],
    ['Mod+J', 'j', 'the Name box'],
    ['Mod+P', 'p', 'print'],
  ])('%s opens %s, for a viewer too', (combo, typed) => {
    const a = makeActions({ readOnly: () => true })
    useShortcuts(a)
    handlerOf(combo).handler(key({ key: typed }))
    expect(
      a.showFindReplace.value || a.focusNameBox.mock.calls.length || a.print.mock.calls.length,
    ).toBeTruthy()
  })

  it('Mod+P prints this sheet', () => {
    const a = makeActions()
    useShortcuts(a)
    handlerOf('Mod+P').handler(key({ key: 'p' }))
    expect(a.print).toHaveBeenCalledWith('sheet')
  })

  it('Mod+Alt+Shift+; enters the date and time', () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 5, 9, 7, 30) })
    const a = makeActions()
    useShortcuts(a)
    handlerOf('Mod+Alt+Shift+Semicolon').handler(key({ key: ':' }))
    vi.useRealTimers()
    expect(a.enterText).toHaveBeenCalledWith('2026-01-05 09:07')
  })

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
  ])('%s+Shift+` sets the automatic number format', (_, mod) => {
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ code: 'Backquote', key: '~', shiftKey: true, ...mod }))
    expect(a.applyNumberFormat).toHaveBeenCalledWith('')
  })
})

describe('Option and AltGr combos (onGlobalKey)', () => {
  it.each([
    [
      'Ctrl+Alt+M on Windows',
      { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true },
      'openCommentPanel',
    ],
    [
      'Cmd+Option+M on a Mac',
      { key: 'µ', code: 'KeyM', metaKey: true, altKey: true },
      'openCommentPanel',
    ],
    [
      'Ctrl+Alt+V on Windows',
      { key: 'v', code: 'KeyV', ctrlKey: true, altKey: true },
      'pasteFormats',
    ],
    [
      'Cmd+Option+V on a Mac',
      { key: '√', code: 'KeyV', metaKey: true, altKey: true },
      'pasteFormats',
    ],
    [
      'Ctrl+Alt+R on Windows',
      { key: 'r', code: 'KeyR', ctrlKey: true, altKey: true },
      'openQuickFilterForActive',
    ],
    [
      'Ctrl+Cmd+R on a Mac',
      { key: 'r', code: 'KeyR', ctrlKey: true, metaKey: true },
      'openQuickFilterForActive',
    ],
  ])('%s runs %s', (name, init, action) => {
    const mac = name.includes('Mac')
    vi.stubGlobal('navigator', { platform: mac ? 'MacIntel' : 'Win32', userAgent: '' })
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    const e = key(init)
    onGlobalKey(e)
    vi.unstubAllGlobals()
    expect(a[action]).toHaveBeenCalledTimes(1)
    expect(e.preventDefault).toHaveBeenCalled()
  })

  it('leaves an AltGr character on Windows alone', () => {
    vi.stubGlobal('navigator', { platform: 'Win32', userAgent: '' })
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    const e = key({ key: 'µ', code: 'KeyM', ctrlKey: true, altKey: true })
    onGlobalKey(e)
    vi.unstubAllGlobals()
    expect(a.openCommentPanel).not.toHaveBeenCalled()
    expect(e.preventDefault).not.toHaveBeenCalled()
  })

  it('does nothing while a cell is being edited', () => {
    const a = makeActions()
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(
      key({ key: 'v', code: 'KeyV', ctrlKey: true, altKey: true, target: { tagName: 'TEXTAREA' } }),
    )
    expect(a.pasteFormats).not.toHaveBeenCalled()
  })

  it('is inert on a read-only sheet', () => {
    const a = makeActions({ readOnly: () => true })
    const { onGlobalKey } = useShortcuts(a)
    onGlobalKey(key({ key: 'm', code: 'KeyM', ctrlKey: true, altKey: true }))
    expect(a.openCommentPanel).not.toHaveBeenCalled()
  })
})

describe('Excel shortcuts on the grid only (onGridKey)', () => {
  beforeEach(() => {
    Object.defineProperty(global, 'document', {
      value: realDocument,
      writable: true,
      configurable: true,
    })
  })

  const gridCases = [
    ['-', 'Minus', false, 'deleteRowsCols', []],
    ['_', 'Minus', true, 'applyBorder', ['none']],
    ['9', 'Digit9', false, 'hideRows', []],
    ['0', 'Digit0', false, 'hideCols', []],
    ['(', 'Digit9', true, 'unhideRows', []],
    [')', 'Digit0', true, 'unhideCols', []],
    ['2', 'Digit2', false, 'toggleFmt', ['bold']],
    ['3', 'Digit3', false, 'toggleFmt', ['italic']],
    ['4', 'Digit4', false, 'toggleFmt', ['underline']],
    ['5', 'Digit5', false, 'toggleFmt', ['strikethrough']],
  ] as const

  for (const [mod, modInit] of [
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
  ] as const) {
    it.each(gridCases)(
      `${mod}+%s (%s, shift %s) runs %s`,
      (typed, code, shiftKey, action, args) => {
        const a = makeActions()
        const { onGridKey } = useShortcuts(a)
        const e = new KeyboardEvent('keydown', {
          key: typed,
          code,
          shiftKey,
          cancelable: true,
          ...modInit,
        })
        onGridKey(e)
        expect(a[action]).toHaveBeenCalledWith(...args)
        expect(e.defaultPrevented).toBe(true)
      },
    )
  }

  it('leaves them to the browser on a read-only sheet', () => {
    const a = makeActions({ readOnly: () => true })
    const { onGridKey } = useShortcuts(a)
    const e = new KeyboardEvent('keydown', {
      key: '-',
      code: 'Minus',
      ctrlKey: true,
      cancelable: true,
    })
    onGridKey(e)
    expect(a.deleteRowsCols).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })

  it('leaves Ctrl+Alt+digits alone (AltGr characters, Google hide shortcuts)', () => {
    const a = makeActions()
    const { onGridKey } = useShortcuts(a)
    const e = new KeyboardEvent('keydown', {
      key: '{',
      code: 'Digit9',
      ctrlKey: true,
      altKey: true,
      cancelable: true,
    })
    onGridKey(e)
    expect(a.hideRows).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })
})

describe('the shortcuts panel lists', () => {
  const listed = () => registered.filter((c) => c.enabled === undefined || c.enabled())

  it('Mod+K for links on the grid while it is open, and never takes Mod+K otherwise', () => {
    const a = makeActions()
    useShortcuts(a)
    const modK = registered.find((c) => c.combo === 'Mod+K')
    expect(modK.handler).toBeUndefined()
    expect(modK.preventDefault).toBe(false)
    expect(modK.enabled()).toBe(false)
    a.shortcutsOpen.value = true
    expect(modK.enabled()).toBe(true)
    expect(modK.description).toBe('Insert hyperlink (on the grid)')
  })

  it.each([
    'Mod+Minus',
    'Mod+Digit9',
    'Mod+Digit0',
    'Mod+Shift+Digit9',
    'Mod+Shift+Digit0',
    'Mod+Shift+Minus',
    'Mod+Digit2',
    'Mod+Alt+M',
    'Mod+Alt+V',
    'Home',
    'End',
    'Ctrl+Space',
    'Ctrl+Shift+Digit1',
    'Ctrl+Shift+Backtick',
  ])('%s', (combo) => {
    useShortcuts(makeActions())
    expect(listed().some((c) => c.combo === combo)).toBe(true)
  })

  it.each([
    ['Shift+Delete', 'Cut'],
    ['Ctrl+Insert', 'Copy'],
    ['Shift+Insert', 'Paste'],
    ['Mod+Backspace', 'Scroll to the active cell'],
  ])('%s as %s, and leaves the key to the grid and the browser', (combo, description) => {
    useShortcuts(makeActions())
    const row = listed().find((c) => c.combo === combo)
    expect(row?.description).toBe(description)
    expect(row?.handler).toBeUndefined()
    expect(row?.preventDefault).toBe(false)
  })

  it('F4 as repeat on the grid and the $ toggle in a formula', () => {
    useShortcuts(makeActions())
    const f4 = registered.filter((c) => c.combo === 'F4')
    expect(f4).toHaveLength(1)
    expect(f4[0].description).toBe('Repeat last action, or toggle $ in a formula')
  })

  it('Ctrl+Space, not Cmd+Space (Spotlight), for selecting a column', () => {
    useShortcuts(makeActions())
    expect(registered.some((c) => c.combo === 'Mod+Space')).toBe(false)
  })
})
