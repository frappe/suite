import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'

import CellListMenu from './CellListMenu.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dropdown')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/composables/usePortalTarget')),
}))

Element.prototype.scrollIntoView ??= () => {}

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
  document.body.innerHTML = ''
})

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const RULE = { options: ['Open', 'Done', 'Mine'], colors: { Mine: '#1e3a8a' } }

async function openList(value = '') {
  const on = { onPick: vi.fn(), onClose: vi.fn(), onEdit: vi.fn() }
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(CellListMenu, {
        x: 40,
        y: 60,
        width: 100,
        options: RULE.options,
        rule: RULE,
        value,
        ...on,
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await settle()
  return on
}

const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const byText = (text: string) => items().find((el) => el.textContent?.trim() === text)!
const press = async (key: string) => {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
  await settle()
}

describe('CellListMenu', () => {
  it('lists the options as coloured chips with the current one checked', async () => {
    await openList('Done')
    expect(items().map((el) => el.textContent?.trim())).toEqual([
      'Open',
      'Done',
      'Mine',
      'Clear',
      'Edit options',
    ])
    expect(byText('Done').getAttribute('data-state')).toBe('checked')
    expect(byText('Open').getAttribute('data-state')).not.toBe('checked')
    const chip = byText('Mine').querySelector<HTMLElement>('.sn-list-chip')!
    expect(chip.style.background).toBe('rgb(30, 58, 138)')
    expect(chip.style.color).toBe('var(--gray-50)')
    const open = byText('Open').querySelector<HTMLElement>('.sn-list-chip')!
    expect(open.style.background).not.toBe('')
  })

  it('offers Clear only when the cell has a value', async () => {
    await openList('')
    expect(items().map((el) => el.textContent?.trim())).toEqual([
      'Open',
      'Done',
      'Mine',
      'Edit options',
    ])
  })

  it('picks an option on click', async () => {
    const { onPick } = await openList()
    byText('Mine').click()
    await settle()
    expect(onPick).toHaveBeenCalledWith('Mine')
  })

  it('picks with the arrow keys and Enter', async () => {
    const { onPick } = await openList()
    await press('ArrowDown')
    await press('ArrowDown')
    expect(document.activeElement?.textContent?.trim()).toBe('Done')
    await press('Enter')
    expect(onPick).toHaveBeenCalledWith('Done')
  })

  it('clears the cell from Clear', async () => {
    const { onPick } = await openList('Open')
    byText('Clear').click()
    await settle()
    expect(onPick).toHaveBeenCalledWith('')
  })

  it('ends with an Edit options row that asks to edit the list', async () => {
    const { onPick, onEdit } = await openList('Open')
    const last = items().at(-1)!
    expect(last.textContent?.trim()).toBe('Edit options')
    expect(last.querySelector('.lucide-pencil')).not.toBeNull()
    last.click()
    await settle()
    expect(onEdit).toHaveBeenCalledOnce()
    expect(onPick).not.toHaveBeenCalled()
  })

  it('closes on Escape without picking', async () => {
    const { onPick, onClose } = await openList()
    await press('Escape')
    expect(onClose).toHaveBeenCalled()
    expect(onPick).not.toHaveBeenCalled()
  })
})
