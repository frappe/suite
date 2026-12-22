import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import SheetTabMenu from './SheetTabMenu.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dropdown')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/composables/usePortalTarget')),
}))

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const label = (el: Element) => el.textContent?.trim()
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const item = (text: string) => items().find((el) => label(el) === text)!
const press = async (key: string) => {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
  await settle()
}

type Peer = { user: string; full_name: string }

async function mountMenu({
  locked = false,
  canDelete = true,
  color = '',
  peers = [],
  readOnly = false,
}: {
  locked?: boolean
  canDelete?: boolean
  color?: string
  peers?: Peer[]
  readOnly?: boolean
} = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const on = {
    onRename: vi.fn(),
    onDuplicate: vi.fn(),
    onSetColor: vi.fn(),
    onClose: vi.fn(),
    onToggleProtect: vi.fn(),
    onDelete: vi.fn(),
    onGoTo: vi.fn(),
  }
  const app = createApp({
    setup: () => () =>
      h(SheetTabMenu, {
        menu: { x: 20, bottom: 40 },
        locked,
        canDelete,
        color,
        peers,
        readOnly,
        ...on,
      }),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await settle()
  return on
}

const groups = () =>
  [...document.querySelectorAll('[data-slot="group"]')].map((g) =>
    [...g.querySelectorAll('[role="menuitem"]')].map(label),
  )

describe('SheetTabMenu', () => {
  it('lists the tab actions, then Delete on its own in red', async () => {
    await mountMenu()
    expect(groups()).toEqual([['Rename', 'Duplicate', 'Tab colour', 'Protect sheet'], ['Delete']])
    expect(item('Delete').querySelector('.text-ink-red-7')).not.toBeNull()
    expect(item('Rename').querySelector('.text-ink-red-7')).toBeNull()
  })

  it('names the protect item by the sheet’s state', async () => {
    await mountMenu({ locked: true })
    expect(item('Unprotect sheet')).toBeTruthy()
  })

  it('runs each item', async () => {
    const on = await mountMenu()
    item('Rename').click()
    item('Duplicate').click()
    item('Protect sheet').click()
    item('Delete').click()
    await settle()
    expect(on.onRename).toHaveBeenCalledTimes(1)
    expect(on.onDuplicate).toHaveBeenCalledTimes(1)
    expect(on.onToggleProtect).toHaveBeenCalledTimes(1)
    expect(on.onDelete).toHaveBeenCalledTimes(1)
  })

  it('cannot delete the last sheet', async () => {
    const on = await mountMenu({ canDelete: false })
    expect(item('Delete').hasAttribute('data-disabled')).toBe(true)
    item('Delete').click()
    await settle()
    expect(on.onDelete).not.toHaveBeenCalled()
  })

  it('picks a tab colour from a submenu of dots, or clears it', async () => {
    const on = await mountMenu({ color: '#3b82f6' })
    item('Tab colour').focus()
    await press('ArrowRight')
    const dots = items().filter((el) => el.querySelector('.sn-tab-dot'))
    expect(dots.map(label)).toEqual([
      'No colour',
      'Red',
      'Orange',
      'Yellow',
      'Green',
      'Teal',
      'Blue',
      'Purple',
      'Pink',
      'Gray',
    ])
    item('Green').click()
    await settle()
    expect(on.onSetColor).toHaveBeenLastCalledWith('#22c55e')
    expect(on.onClose).toHaveBeenCalled()
  })

  it('clears the colour with No colour', async () => {
    const on = await mountMenu({ color: '#3b82f6' })
    item('Tab colour').focus()
    await press('ArrowRight')
    item('No colour').click()
    await settle()
    expect(on.onSetColor).toHaveBeenLastCalledWith('')
  })

  it('closes on Escape without running anything', async () => {
    const on = await mountMenu()
    await press('Escape')
    expect(on.onClose).toHaveBeenCalled()
    expect(on.onDelete).not.toHaveBeenCalled()
  })

  it('offers Go to <person> for each person on the tab, by keyboard', async () => {
    const on = await mountMenu({
      peers: [
        { user: 'a@x.com', full_name: 'Asha Rao' },
        { user: 'b@x.com', full_name: 'Ben Ito' },
      ],
    })
    expect(groups()).toEqual([
      ['Rename', 'Duplicate', 'Tab colour', 'Protect sheet'],
      ['Delete'],
      ['Go to Asha Rao', 'Go to Ben Ito'],
    ])
    for (let i = 0; i < 7; i++) await press('ArrowDown')
    expect(label(document.activeElement!)).toBe('Go to Ben Ito')
    await press('Enter')
    expect(on.onGoTo).toHaveBeenCalledWith('b@x.com')
  })

  it('shows only the people in a read-only sheet', async () => {
    await mountMenu({ readOnly: true, peers: [{ user: 'a@x.com', full_name: 'Asha Rao' }] })
    expect(groups()).toEqual([['Go to Asha Rao']])
  })
})
