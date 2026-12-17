import { useKeyboardShortcut } from 'frappe-ui'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

import { useShortcuts } from './useShortcuts.js'

vi.mock('frappe-ui', async () => ({
  useKeyboardShortcut: (
    await import('../../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')
  ).useKeyboardShortcut,
}))

const save = vi.fn()
const enterText = vi.fn()
const insertRowsCols = vi.fn()
const clearFormatting = vi.fn()
const shortcutsOpen = ref(false)
const suiteSearch = vi.fn()
let app: ReturnType<typeof createApp>

beforeEach(() => {
  shortcutsOpen.value = false
  const setup = () => {
    useKeyboardShortcut({ combo: 'Mod+K', description: 'Search Suite', handler: suiteSearch })
    useShortcuts({
      onSave: save,
      enterText,
      insertRowsCols,
      clearFormatting,
      shortcutsOpen,
    })
    return () => h('div')
  }
  app = createApp(defineComponent({ setup }))
  app.mount(document.createElement('div'))
})
afterEach(() => {
  app.unmount()
  vi.clearAllMocks()
})

function press(code: string, key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', {
    code,
    key,
    shiftKey,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  document.body.dispatchEvent(event)
  return event
}

it('runs the punctuation shortcuts on a US keyboard', () => {
  press('Slash', '/')
  press('Semicolon', ';')
  press('Semicolon', ':', true)
  press('Equal', '+', true)
  press('Backslash', '\\')

  expect(shortcutsOpen.value).toBe(true)
  expect(enterText).toHaveBeenCalledTimes(2)
  expect(insertRowsCols).toHaveBeenCalledTimes(1)
  expect(clearFormatting).toHaveBeenCalledTimes(1)
})

it.each([
  ['German Ctrl+-', 'Slash', '-', false],
  ['French Ctrl+M', 'Semicolon', 'm', false],
  ['Dvorak Ctrl+Shift+]', 'Equal', '}', true],
  ['German Ctrl+#', 'Backslash', '#', false],
])('leaves %s to the browser', (_name, code, key, shift) => {
  expect(press(code, key, shift).defaultPrevented).toBe(false)

  expect(shortcutsOpen.value).toBe(false)
  for (const action of [enterText, insertRowsCols, clearFormatting])
    expect(action).not.toHaveBeenCalled()
})

it('still saves with Ctrl+S on Dvorak, where S sits on the semicolon key', () => {
  press('Semicolon', 's')

  expect(save).toHaveBeenCalledTimes(1)
  expect(enterText).not.toHaveBeenCalled()
})

it('leaves Ctrl+K to Suite search off the grid, with the panel listing it for links', () => {
  press('KeyK', 'k')

  expect(suiteSearch).toHaveBeenCalledTimes(1)
})
