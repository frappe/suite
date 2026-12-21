import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

import { getShortcutGroups } from '../../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut'
import { _resetKeyboardShortcutWarnings as resetComboCache } from '../../../../../../node_modules/frappe-ui/src/utils/keyboardShortcutCombo'
import { useShortcuts } from './useShortcuts.js'

vi.mock('frappe-ui', async () => ({
  useKeyboardShortcut: (
    await import('../../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')
  ).useKeyboardShortcut,
}))

const names = [
  'undo',
  'redo',
  'onSave',
  'toggleFmt',
  'repeatLast',
  'toggleShowFormulas',
  'openFindReplace',
  'openHyperlinkDialog',
  'openCommentPanel',
  'openQuickFilterForActive',
  'fillDown',
  'fillRight',
  'insertRowsCols',
  'deleteRowsCols',
  'applyNumberFormat',
  'pasteValues',
  'clearFormatting',
  'hideRows',
  'hideCols',
  'unhideRows',
  'unhideCols',
  'enterText',
  'focusNameBox',
  'setAlign',
  'applyBorder',
  'addSheet',
  'print',
  'insertChart',
  'switchSheetBy',
  'pasteFormats',
  'openVersionHistory',
  'openContextMenuAtCell',
]

type Init = KeyboardEventInit & { key: string }
type Handlers = { onGlobalKey: (e: KeyboardEvent) => void; onGridKey: (e: KeyboardEvent) => void }

const PLATFORMS = [
  { name: 'Mac', platform: 'MacIntel', userAgent: 'Macintosh', mod: { metaKey: true } },
  { name: 'Windows/Linux', platform: 'Win32', userAgent: 'Windows', mod: { ctrlKey: true } },
] as const

describe.each(PLATFORMS)('Google Sheets keys on $name', ({ platform, userAgent, mod, name }) => {
  const mac = name === 'Mac'
  let actions: Record<string, Mock>
  let handlers: Handlers
  let app: ReturnType<typeof createApp>

  beforeEach(() => {
    vi.stubGlobal('navigator', { platform, userAgent })
    resetComboCache()
    actions = Object.fromEntries(names.map((n) => [n, vi.fn()]))
    app = createApp(
      defineComponent({
        setup() {
          handlers = useShortcuts({
            ...actions,
            shortcutsOpen: ref(false),
            readOnly: () => false,
          })
          return () => h('div')
        },
      }),
    )
    app.mount(document.createElement('div'))
  })
  afterEach(() => {
    app.unmount()
    vi.unstubAllGlobals()
  })

  function press(init: Init, target: HTMLElement = document.body) {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
  }

  function pressGrid(init: Init) {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    handlers.onGridKey(event)
    handlers.onGlobalKey(event)
    return event
  }

  function expectUntouched(event: KeyboardEvent) {
    expect(event.defaultPrevented).toBe(false)
    for (const n of names) expect(actions[n], n).not.toHaveBeenCalled()
  }

  it('lists the new keys in the shortcuts panel', () => {
    const entries = getShortcutGroups().flatMap((g) => g.shortcuts)
    const combosOf = (text: string) =>
      entries
        .filter((e) => e.description.includes(text))
        .flatMap((e) => [e.combo, ...e.altCombos].map(String))
    expect(combosOf('Version history')).toContain('Mod+Alt+Shift+H')
    expect(combosOf('context menu')).toEqual(
      expect.arrayContaining(['Mod+Shift+Backslash', 'Shift+F10']),
    )
    expect(combosOf('Open the link')).toContain('Alt+Enter')
  })

  it('opens version history with Mod+Alt+Shift+H', () => {
    const init: Init = mac
      ? { key: 'Ó', code: 'KeyH', metaKey: true, altKey: true, shiftKey: true }
      : { key: 'H', code: 'KeyH', ctrlKey: true, altKey: true, shiftKey: true }
    const event = pressGrid(init)
    expect(actions.openVersionHistory).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('does not open version history from a text field', () => {
    const editor = document.createElement('textarea')
    document.body.append(editor)
    const init: Init = mac
      ? { key: 'Ó', code: 'KeyH', metaKey: true, altKey: true, shiftKey: true }
      : { key: 'H', code: 'KeyH', ctrlKey: true, altKey: true, shiftKey: true }
    press(init, editor)
    expect(actions.openVersionHistory).not.toHaveBeenCalled()
    editor.remove()
  })

  const contextMenuKeys: [string, Init][] = [
    ['Mod+Shift+\\', { key: '|', code: 'Backslash', shiftKey: true, ...mod }],
    ['Shift+F10', { key: 'F10', code: 'F10', shiftKey: true }],
  ]
  it.each(contextMenuKeys)('opens the context menu with %s', (_label, init) => {
    const event = press(init)
    expect(actions.openContextMenuAtCell).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('does not open the context menu from a text field', () => {
    const editor = document.createElement('textarea')
    document.body.append(editor)
    press({ key: 'F10', code: 'F10', shiftKey: true }, editor)
    expect(actions.openContextMenuAtCell).not.toHaveBeenCalled()
    editor.remove()
  })

  it('leaves Ctrl+Shift+\\ alone on a Mac, where Google Sheets uses Cmd', () => {
    if (!mac) return
    expectUntouched(press({ key: '|', code: 'Backslash', shiftKey: true, ctrlKey: true }))
  })

  it('keeps Mod+\\ as clear formatting', () => {
    press({ key: '\\', code: 'Backslash', ...mod })
    expect(actions.clearFormatting).toHaveBeenCalledTimes(1)
    expect(actions.openContextMenuAtCell).not.toHaveBeenCalled()
  })
})

describe('Firefox on a Mac, which reports AltGraph for Option', () => {
  it('still hides rows with Cmd+Option+9', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Macintosh' })
    resetComboCache()
    const hideRows = vi.fn()
    let handlers: Handlers
    const app = createApp(
      defineComponent({
        setup() {
          handlers = useShortcuts({ hideRows, shortcutsOpen: ref(false), readOnly: () => false })
          return () => h('div')
        },
      }),
    )
    app.mount(document.createElement('div'))
    const event = new KeyboardEvent('keydown', {
      key: '9',
      code: 'Digit9',
      metaKey: true,
      altKey: true,
      modifierAltGraph: true,
      bubbles: true,
      cancelable: true,
    })
    document.body.dispatchEvent(event)
    handlers!.onGlobalKey(event)
    expect(hideRows).toHaveBeenCalledTimes(1)
    app.unmount()
    vi.unstubAllGlobals()
  })
})

describe('AltGr typing on a Windows layout', () => {
  let actions: Record<string, Mock>
  let handlers: Handlers
  let app: ReturnType<typeof createApp>

  beforeEach(() => {
    vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Windows' })
    resetComboCache()
    actions = Object.fromEntries(names.map((n) => [n, vi.fn()]))
    app = createApp(
      defineComponent({
        setup() {
          handlers = useShortcuts({
            ...actions,
            shortcutsOpen: ref(false),
            readOnly: () => false,
          })
          return () => h('div')
        },
      }),
    )
    app.mount(document.createElement('div'))
  })
  afterEach(() => {
    app.unmount()
    vi.unstubAllGlobals()
  })

  const altGr = (init: Init): KeyboardEventInit & { key: string } => ({
    ...init,
    ctrlKey: true,
    altKey: true,
    modifierAltGraph: true,
  })

  const typed: [string, Init][] = [
    ['German @ (AltGr+Q)', { key: '@', code: 'KeyQ' }],
    ['German € (AltGr+E)', { key: '€', code: 'KeyE' }],
    ['German [ (AltGr+8)', { key: '[', code: 'Digit8' }],
    ['German ] (AltGr+9)', { key: ']', code: 'Digit9' }],
    ['German } (AltGr+0)', { key: '}', code: 'Digit0' }],
    ['German { (AltGr+7)', { key: '{', code: 'Digit7' }],
    ['Polish ż (AltGr+Z)', { key: 'ż', code: 'KeyZ' }],
    ['layout = on the Equal key', { key: '≠', code: 'Equal' }],
    ['layout \\ on the Minus key', { key: '\\', code: 'Minus' }],
    ['German µ (AltGr+M)', { key: 'µ', code: 'KeyM' }],
    ['layout ^ on the V key', { key: '^', code: 'KeyV' }],
    ['layout ~ on the R key', { key: '~', code: 'KeyR' }],
    ['layout ĥ on Ctrl+Alt+Shift+H', { key: 'Ĥ', code: 'KeyH', shiftKey: true }],
    ['layout ; with Shift', { key: ':', code: 'Semicolon', shiftKey: true }],
  ]

  it.each(typed)('lets %s type, on the page and on the grid', (_label, init) => {
    const page = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ...altGr(init),
    })
    document.body.dispatchEvent(page)
    expect(page.defaultPrevented).toBe(false)

    const grid = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ...altGr(init),
    })
    handlers.onGridKey(grid)
    handlers.onGlobalKey(grid)
    expect(grid.defaultPrevented).toBe(false)

    for (const n of names) expect(actions[n], n).not.toHaveBeenCalled()
  })

  it('still runs Ctrl+Alt+9 (hide rows) on a US layout', () => {
    const event = new KeyboardEvent('keydown', {
      key: '9',
      code: 'Digit9',
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    })
    document.body.dispatchEvent(event)
    expect(actions.hideRows).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('still inserts rows with Ctrl+Alt+= on a US layout', () => {
    const event = new KeyboardEvent('keydown', {
      key: '=',
      code: 'Equal',
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    })
    handlers.onGlobalKey(event)
    expect(actions.insertRowsCols).toHaveBeenCalledTimes(1)
  })
})
