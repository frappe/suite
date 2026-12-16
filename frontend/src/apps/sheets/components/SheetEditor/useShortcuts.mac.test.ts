import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi, type Mock } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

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
  'runSmartFill',
  'insertRowsCols',
  'pasteValues',
  'clearFormatting',
  'hideRows',
  'hideCols',
  'enterText',
  'focusNameBox',
  'setAlign',
  'applyBorder',
  'switchSheetBy',
  'addSheet',
  'print',
  'insertChart',
]
const actions: Record<string, Mock> = Object.fromEntries(names.map((n) => [n, vi.fn()]))
const shortcutsOpen = ref(false)
let app: ReturnType<typeof createApp>

beforeAll(() => {
  vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Macintosh' })
})
afterAll(() => vi.unstubAllGlobals())

beforeEach(() => {
  shortcutsOpen.value = false
  app = createApp(
    defineComponent({
      setup() {
        useShortcuts({ ...actions, shortcutsOpen, readOnly: () => false })
        return () => h('div')
      },
    }),
  )
  app.mount(document.createElement('div'))
})
afterEach(() => {
  app.unmount()
  vi.clearAllMocks()
})

type Init = KeyboardEventInit & { key: string }

function press(init: Init) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  document.body.dispatchEvent(event)
  return event
}

const cmd = (key: string, more: Partial<Init> = {}): Init => ({ key, metaKey: true, ...more })

const cases: [string, Init, string, unknown[]][] = [
  ['⌘Z', cmd('z', { code: 'KeyZ' }), 'undo', []],
  ['⌘⇧Z', cmd('z', { code: 'KeyZ', shiftKey: true }), 'redo', []],
  ['⌘Y', cmd('y', { code: 'KeyY' }), 'redo', []],
  ['⌘B', cmd('b', { code: 'KeyB' }), 'toggleFmt', ['bold']],
  ['⌘I', cmd('i', { code: 'KeyI' }), 'toggleFmt', ['italic']],
  ['⌘U', cmd('u', { code: 'KeyU' }), 'toggleFmt', ['underline']],
  ['⌘⇧X', cmd('x', { code: 'KeyX', shiftKey: true }), 'toggleFmt', ['strikethrough']],
  [
    '⌥⇧5',
    { key: 'ﬁ', code: 'Digit5', altKey: true, shiftKey: true },
    'toggleFmt',
    ['strikethrough'],
  ],
  ['⌘D', cmd('d', { code: 'KeyD' }), 'fillDown', []],
  ['⌘R', cmd('r', { code: 'KeyR' }), 'fillRight', []],
  ['⌘E', cmd('e', { code: 'KeyE' }), 'runSmartFill', []],
  ['⌘⇧V', cmd('v', { code: 'KeyV', shiftKey: true }), 'pasteValues', []],
  ['⌘L', cmd('l', { code: 'KeyL' }), 'openHyperlinkDialog', []],
  ['⌘F', cmd('f', { code: 'KeyF' }), 'openFindReplace', []],
  ['⌘⇧H', cmd('h', { code: 'KeyH', shiftKey: true }), 'openFindReplace', []],
  ['⌘G', cmd('g', { code: 'KeyG' }), 'focusNameBox', []],
  ['⌘J', cmd('j', { code: 'KeyJ' }), 'focusNameBox', []],
  ['⌘S', cmd('s', { code: 'KeyS' }), 'onSave', []],
  ['⌘P', cmd('p', { code: 'KeyP' }), 'print', ['sheet']],
  ['⌘;', cmd(';', { code: 'Semicolon' }), 'enterText', [expect.any(String)]],
  ['⌘⇧;', cmd(':', { code: 'Semicolon', shiftKey: true }), 'enterText', [expect.any(String)]],
  [
    '⌘⌥⇧;',
    cmd('Ú', { code: 'Semicolon', shiftKey: true, altKey: true }),
    'enterText',
    [expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d$/)],
  ],
  ['⌘⇧=', cmd('+', { code: 'Equal', shiftKey: true }), 'insertRowsCols', []],
  ['⌘\\', cmd('\\', { code: 'Backslash' }), 'clearFormatting', []],
  ['⌘⌥9', cmd('ª', { code: 'Digit9', altKey: true }), 'hideRows', []],
  ['⌘⌥0', cmd('º', { code: 'Digit0', altKey: true }), 'hideCols', []],
  ['⌘⇧L', cmd('l', { code: 'KeyL', shiftKey: true }), 'setAlign', ['left']],
  ['⌘⇧E', cmd('e', { code: 'KeyE', shiftKey: true }), 'setAlign', ['center']],
  ['⌘⇧R', cmd('r', { code: 'KeyR', shiftKey: true }), 'setAlign', ['right']],
  ['⌥⇧1', { key: '⁄', code: 'Digit1', altKey: true, shiftKey: true }, 'applyBorder', ['top']],
  ['⌥⇧7', { key: '‡', code: 'Digit7', altKey: true, shiftKey: true }, 'applyBorder', ['outside']],
  ['⌘⇧7', cmd('&', { code: 'Digit7', shiftKey: true }), 'applyBorder', ['outside']],
  ['⌃`', { key: '`', code: 'Backquote', ctrlKey: true }, 'toggleShowFormulas', []],
  ['⇧F11', { key: 'F11', code: 'F11', shiftKey: true }, 'addSheet', []],
  ['⌥F1', { key: 'F1', code: 'F1', altKey: true }, 'insertChart', []],
  [
    '⌃⇧PageDown',
    { key: 'PageDown', code: 'PageDown', ctrlKey: true, shiftKey: true },
    'switchSheetBy',
    [1],
  ],
  ['⇧F2', { key: 'F2', code: 'F2', shiftKey: true }, 'openCommentPanel', []],
  ['⌥↓', { key: 'ArrowDown', code: 'ArrowDown', altKey: true }, 'openQuickFilterForActive', []],
  ['F4', { key: 'F4', code: 'F4' }, 'repeatLast', []],
]

it.each(cases)('%s works on a Mac', (_name, init, action, args) => {
  const event = press(init)

  expect(actions[action]).toHaveBeenCalledTimes(1)
  if (args.length) expect(actions[action]).toHaveBeenCalledWith(...args)
  expect(event.defaultPrevented).toBe(true)
})

it('⌘/ opens the shortcuts panel on a Mac', () => {
  press(cmd('/', { code: 'Slash' }))
  expect(shortcutsOpen.value).toBe(true)
})

it('Ctrl+B is not bold on a Mac, where Cmd is the modifier', () => {
  press({ key: 'b', code: 'KeyB', ctrlKey: true })
  expect(actions.toggleFmt).not.toHaveBeenCalled()
})
