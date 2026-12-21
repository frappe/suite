import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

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
]

type Init = KeyboardEventInit & { key: string }
type Handlers = { onGlobalKey: (e: KeyboardEvent) => void; onGridKey: (e: KeyboardEvent) => void }

const PLATFORMS = [
  { name: 'Mac', platform: 'MacIntel', userAgent: 'Macintosh', mod: { metaKey: true } },
  { name: 'Windows/Linux', platform: 'Win32', userAgent: 'Windows', mod: { ctrlKey: true } },
] as const

describe.each(PLATFORMS)('browser keys on $name', ({ platform, userAgent, mod, name }) => {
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

  const left: [string, Init][] = [
    ['Mod+L (address bar)', { key: 'l', code: 'KeyL', ...mod }],
    ['Mod+E (search / find selection)', { key: 'e', code: 'KeyE', ...mod }],
    ['Mod+Shift+= (zoom in)', { key: '+', code: 'Equal', shiftKey: true, ...mod }],
    ['Mod+- (zoom out)', { key: '-', code: 'Minus', ...mod }],
    ['Mod+Shift+- (zoom out)', { key: '_', code: 'Minus', shiftKey: true, ...mod }],
    ['Mod+2 (tab 2)', { key: '2', code: 'Digit2', ...mod }],
    ['Mod+3 (tab 3)', { key: '3', code: 'Digit3', ...mod }],
    ['Mod+4 (tab 4)', { key: '4', code: 'Digit4', ...mod }],
    ['Mod+5 (tab 5)', { key: '5', code: 'Digit5', ...mod }],
    ['Mod+9 (last tab)', { key: '9', code: 'Digit9', ...mod }],
    ['Mod+0 (reset zoom)', { key: '0', code: 'Digit0', ...mod }],
    ['Mod+G (find next)', { key: 'g', code: 'KeyG', ...mod }],
    [
      'Ctrl+Shift+PageDown (move tab)',
      { key: 'PageDown', code: 'PageDown', ctrlKey: true, shiftKey: true },
    ],
    [
      'Ctrl+Shift+PageUp (move tab)',
      { key: 'PageUp', code: 'PageUp', ctrlKey: true, shiftKey: true },
    ],
  ]

  it.each(left)('leaves %s to the browser', (_label, init) => {
    expectUntouched(press(init))
    expectUntouched(pressGrid(init))
  })

  const keptBrowserKeys: [string, Init, string][] = [
    ['Mod+F', { key: 'f', code: 'KeyF', ...mod }, 'openFindReplace'],
    ['Mod+Shift+H', { key: 'h', code: 'KeyH', shiftKey: true, ...mod }, 'openFindReplace'],
    ['Mod+D', { key: 'd', code: 'KeyD', ...mod }, 'fillDown'],
    ['Mod+R', { key: 'r', code: 'KeyR', ...mod }, 'fillRight'],
    ['Mod+S', { key: 's', code: 'KeyS', ...mod }, 'onSave'],
    ['Mod+P', { key: 'p', code: 'KeyP', ...mod }, 'print'],
    ['Mod+J', { key: 'j', code: 'KeyJ', ...mod }, 'focusNameBox'],
    ['Mod+B', { key: 'b', code: 'KeyB', ...mod }, 'toggleFmt'],
  ]

  it.each(keptBrowserKeys)('still takes %s, which Google Sheets takes too', (_l, init, action) => {
    const event = press(init)
    expect(actions[action]).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  const sheetKeys: [string, Init, number][] = [
    ['Alt+Down', { key: 'ArrowDown', code: 'ArrowDown', altKey: true }, 1],
    ['Alt+Up', { key: 'ArrowUp', code: 'ArrowUp', altKey: true }, -1],
    ['Mod+Alt+]', { key: ']', code: 'BracketRight', altKey: true, ...mod }, 1],
    ['Mod+Alt+[', { key: '[', code: 'BracketLeft', altKey: true, ...mod }, -1],
  ]

  it.each(sheetKeys)('%s switches sheet, as in Google Sheets', (_label, init, step) => {
    const event = press(init)
    expect(actions.switchSheetBy).toHaveBeenCalledWith(step)
    expect(actions.openQuickFilterForActive).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
  })

  it('opens the link dialog with Mod+K on the grid', () => {
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      code: 'KeyK',
      cancelable: true,
      ...mod,
    })
    handlers.onGridKey(event)
    expect(actions.openHyperlinkDialog).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  if (mac) {
    it('strikes through with Cmd+Shift+X, and Option+Shift+5 types its character', () => {
      press({ key: 'x', code: 'KeyX', metaKey: true, shiftKey: true })
      expect(actions.toggleFmt).toHaveBeenCalledWith('strikethrough')
      actions.toggleFmt.mockClear()
      expectUntouched(press({ key: 'ﬁ', code: 'Digit5', altKey: true, shiftKey: true }))
    })

    it.each([
      ['Cmd+Shift+PageDown', 'PageDown', 1],
      ['Cmd+Shift+PageUp', 'PageUp', -1],
    ] as const)('%s switches sheet', (_label, key, step) => {
      press({ key, code: key, metaKey: true, shiftKey: true })
      expect(actions.switchSheetBy).toHaveBeenCalledWith(step)
    })

    it('goes to a cell or range with Ctrl+G, Google Sheets’ Mac key', () => {
      const event = press({ key: 'g', code: 'KeyG', ctrlKey: true })
      expect(actions.focusNameBox).toHaveBeenCalledTimes(1)
      expect(event.defaultPrevented).toBe(true)
    })

    const leftToSystem: [string, Init][] = [
      ['Cmd+H (hide app)', { key: 'h', code: 'KeyH', metaKey: true }],
      ['Cmd+` (switch window)', { key: '`', code: 'Backquote', metaKey: true }],
    ]
    it.each(leftToSystem)('leaves %s to the system', (_label, init) => {
      expectUntouched(press(init))
    })

    it('still shows formulas with Ctrl+`', () => {
      press({ key: '`', code: 'Backquote', ctrlKey: true })
      expect(actions.toggleShowFormulas).toHaveBeenCalledTimes(1)
    })

    it.each('aekfbndhpyl'.split(''))(
      'leaves Ctrl+%s to the macOS text editing keys, in a cell and on the grid',
      (letter) => {
        const code = `Key${letter.toUpperCase()}`
        const editor = document.createElement('textarea')
        document.body.append(editor)
        expectUntouched(press({ key: letter, code, ctrlKey: true }, editor))
        expectUntouched(pressGrid({ key: letter, code, ctrlKey: true }))
        editor.remove()
      },
    )

    it('still formats numbers with Ctrl+Shift+1, Google Sheets’ Mac key', () => {
      const event = pressGrid({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true })
      expect(actions.applyNumberFormat).toHaveBeenCalledWith('number')
      expect(event.defaultPrevented).toBe(true)
    })

    it.each([
      ['å', 'KeyA'],
      ['∂', 'KeyD'],
      ['©', 'KeyG'],
      ['ß', 'KeyS'],
      ['ƒ', 'KeyF'],
      ['˙', 'KeyH'],
      ['π', 'KeyP'],
      ['ç', 'KeyC'],
      ['∑', 'KeyW'],
      ['¬', 'KeyL'],
      ['Ω', 'KeyZ'],
    ])('lets Option+letter type %s into a cell', (char, code) => {
      const editor = document.createElement('textarea')
      document.body.append(editor)
      expectUntouched(press({ key: char, code, altKey: true }, editor))
      expectUntouched(pressGrid({ key: char, code, altKey: true }))
      editor.remove()
    })
  } else {
    it('strikes through with Alt+Shift+5, and leaves Ctrl+Shift+X (context menu) alone', () => {
      press({ key: '%', code: 'Digit5', altKey: true, shiftKey: true })
      expect(actions.toggleFmt).toHaveBeenCalledWith('strikethrough')
      actions.toggleFmt.mockClear()
      expectUntouched(press({ key: 'x', code: 'KeyX', ctrlKey: true, shiftKey: true }))
    })

    it('keeps the Windows key from acting as Ctrl', () => {
      expectUntouched(press({ key: 'b', code: 'KeyB', metaKey: true }))
      expectUntouched(pressGrid({ key: 'k', code: 'KeyK', metaKey: true }))
    })

    const stillTaken: [string, Init][] = [
      ['Ctrl+H', { key: 'h', code: 'KeyH', ctrlKey: true }],
      ['Ctrl+`', { key: '`', code: 'Backquote', ctrlKey: true }],
    ]
    it.each(stillTaken)('still takes %s, which Google Sheets takes too', (_label, init) => {
      const event = press(init)
      expect(event.defaultPrevented).toBe(true)
    })
  }
})
