import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'

import { getShortcutGroups } from '../../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut'
import { _resetKeyboardShortcutWarnings as resetComboCache } from '../../../../../../node_modules/frappe-ui/src/utils/keyboardShortcutCombo'
import { useShortcuts } from './useShortcuts.js'

vi.mock('frappe-ui', async () => ({
  useKeyboardShortcut: (
    await import('../../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')
  ).useKeyboardShortcut,
}))

type Init = KeyboardEventInit & { key: string }
type Handlers = { onGlobalKey: (e: KeyboardEvent) => void; onGridKey: (e: KeyboardEvent) => void }

const MENUS = ['file', 'edit', 'view', 'insert', 'format', 'data']

let app: ReturnType<typeof createApp> | null = null
let handlers: Handlers
let openMenu: Mock
let openTabMenuByKey: Mock
let openContextMenuAtCell: Mock

function mount(platform: string, userAgent: string, { readOnly = false } = {}) {
  vi.stubGlobal('navigator', { platform, userAgent })
  resetComboCache()
  openMenu = vi.fn((key: string) => MENUS.includes(key))
  openTabMenuByKey = vi.fn()
  openContextMenuAtCell = vi.fn()
  app = createApp(
    defineComponent({
      setup() {
        handlers = useShortcuts({
          openMenu,
          openTabMenuByKey,
          openContextMenuAtCell,
          shortcutsOpen: ref(false),
          readOnly: () => readOnly,
        })
        return () => h('div')
      },
    }),
  )
  app.mount(document.createElement('div'))
}

afterEach(() => {
  app?.unmount()
  app = null
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function press(init: Init, target: HTMLElement = document.body) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  handlers.onGlobalKey(event)
  return event
}

const letter = (l: string) => ({ key: l, code: `Key${l.toUpperCase()}` })

describe('menu keys on Windows and Linux (Chrome, Edge)', () => {
  it.each([
    ['f', 'file'],
    ['e', 'edit'],
    ['v', 'view'],
    ['i', 'insert'],
    ['o', 'format'],
    ['d', 'data'],
  ])('Alt+%s opens the %s menu, with or without Shift', (l, menu) => {
    mount('Win32', 'Windows Chrome')
    const plain = press({ ...letter(l), altKey: true })
    expect(openMenu).toHaveBeenLastCalledWith(menu)
    expect(plain.defaultPrevented).toBe(true)
    const shifted = press({
      key: l.toUpperCase(),
      code: letter(l).code,
      altKey: true,
      shiftKey: true,
    })
    expect(openMenu).toHaveBeenCalledTimes(2)
    expect(openMenu).toHaveBeenLastCalledWith(menu)
    expect(shifted.defaultPrevented).toBe(true)
  })

  it('opens menus in a read-only sheet too', () => {
    mount('Linux x86_64', 'X11; Linux Chrome', { readOnly: true })
    press({ ...letter('f'), altKey: true })
    expect(openMenu).toHaveBeenCalledWith('file')
  })

  it('leaves Alt+letters for menus Sheets does not have to the browser', () => {
    mount('Win32', 'Windows Chrome')
    for (const l of ['t', 'h', 'n']) {
      const event = press({ ...letter(l), altKey: true })
      expect(event.defaultPrevented, l).toBe(false)
    }
  })

  it('leaves AltGr and Ctrl+Alt letters alone', () => {
    mount('Win32', 'Windows Chrome')
    const altGr = press({
      key: '€',
      code: 'KeyE',
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    })
    const ctrlAlt = press({ ...letter('f'), ctrlKey: true, altKey: true })
    expect(altGr.defaultPrevented).toBe(false)
    expect(ctrlAlt.defaultPrevented).toBe(false)
    expect(openMenu).not.toHaveBeenCalled()
  })

  it('leaves plain Alt+F to Firefox, which keeps it for its own menu bar', () => {
    mount('Win32', 'Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0')
    const plain = press({ ...letter('f'), altKey: true })
    expect(plain.defaultPrevented).toBe(false)
    expect(openMenu).not.toHaveBeenCalled()
    press({ key: 'F', code: 'KeyF', altKey: true, shiftKey: true })
    expect(openMenu).toHaveBeenCalledWith('file')
  })

  it('does not open a menu from an input such as the name box', () => {
    mount('Win32', 'Windows Chrome')
    const box = document.createElement('input')
    document.body.append(box)
    box.focus()
    const event = press({ ...letter('f'), altKey: true }, box)
    expect(event.defaultPrevented).toBe(false)
    expect(openMenu).not.toHaveBeenCalled()
  })

  it('lists the menu keys in the shortcuts panel', () => {
    mount('Win32', 'Windows Chrome')
    const entries = getShortcutGroups().flatMap((g) => g.shortcuts)
    const combos = entries.flatMap((e) => [e.combo, ...e.altCombos].map(String))
    expect(combos).toEqual(expect.arrayContaining(['Alt+F', 'Alt+D', 'Alt+Shift+S']))
  })

  it('lists only Alt+Shift letters in the shortcuts panel on Firefox', () => {
    mount('Win32', 'Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0')
    const entries = getShortcutGroups().flatMap((g) => g.shortcuts)
    const combos = entries.flatMap((e) => [e.combo, ...e.altCombos].map(String))
    expect(combos).toEqual(expect.arrayContaining(['Alt+Shift+F', 'Alt+Shift+D']))
    expect(combos).not.toContain('Alt+F')
  })
})

describe('menu keys on a Mac', () => {
  it.each([
    ['f', 'file'],
    ['o', 'format'],
  ])('Ctrl+Option+%s opens the %s menu', (l, menu) => {
    mount('MacIntel', 'Macintosh')
    const event = press({ key: 'ƒ', code: letter(l).code, ctrlKey: true, altKey: true })
    expect(openMenu).toHaveBeenCalledWith(menu)
    expect(event.defaultPrevented).toBe(true)
  })

  it('lets Option+letter type its character', () => {
    mount('MacIntel', 'Macintosh')
    const option = press({ key: 'ƒ', code: 'KeyF', altKey: true })
    const optionShift = press({ key: 'Ï', code: 'KeyF', altKey: true, shiftKey: true })
    expect(option.defaultPrevented).toBe(false)
    expect(optionShift.defaultPrevented).toBe(false)
    expect(openMenu).not.toHaveBeenCalled()
  })

  it('leaves Cmd+Option letters to their own shortcuts', () => {
    mount('MacIntel', 'Macintosh')
    press({ key: 'ƒ', code: 'KeyF', metaKey: true, ctrlKey: true, altKey: true })
    expect(openMenu).not.toHaveBeenCalled()
  })

  it('lists Ctrl+Option letters in the shortcuts panel', () => {
    mount('MacIntel', 'Macintosh')
    const entries = getShortcutGroups().flatMap((g) => g.shortcuts)
    const combos = entries.flatMap((e) => [e.combo, ...e.altCombos].map(String))
    expect(combos).toEqual(expect.arrayContaining(['Ctrl+Alt+F', 'Alt+Shift+S']))
    expect(combos).not.toContain('Alt+F')
  })
})

describe.each([
  ['Mac', 'MacIntel', 'Macintosh', 'Í'],
  ['Windows', 'Win32', 'Windows Chrome', 'S'],
])('the sheet tab menu on %s', (_name, platform, userAgent, typed) => {
  it('opens with Alt+Shift+S', () => {
    mount(platform, userAgent)
    const event = press({ key: typed, code: 'KeyS', altKey: true, shiftKey: true })
    expect(openTabMenuByKey).toHaveBeenCalledWith(null)
    expect(event.defaultPrevented).toBe(true)
  })

  it('lets Alt+Shift+S type in a text field', () => {
    mount(platform, userAgent)
    const editor = document.createElement('textarea')
    document.body.append(editor)
    const event = press({ key: typed, code: 'KeyS', altKey: true, shiftKey: true }, editor)
    expect(event.defaultPrevented).toBe(false)
    expect(openTabMenuByKey).not.toHaveBeenCalled()
  })

  it('opens the tab menu, not the cell menu, with Shift+F10 on a focused tab', () => {
    mount(platform, userAgent)
    const cell = document.createElement('span')
    cell.dataset.sheetTab = 'Sheet2'
    const tab = document.createElement('button')
    cell.append(tab)
    document.body.append(cell)
    tab.focus()
    const event = press({ key: 'F10', code: 'F10', shiftKey: true }, tab)
    expect(openTabMenuByKey).toHaveBeenCalledWith(cell)
    expect(openContextMenuAtCell).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
  })

  it('still opens the cell menu with Shift+F10 elsewhere', () => {
    mount(platform, userAgent)
    press({ key: 'F10', code: 'F10', shiftKey: true })
    expect(openContextMenuAtCell).toHaveBeenCalledTimes(1)
    expect(openTabMenuByKey).not.toHaveBeenCalled()
  })
})
