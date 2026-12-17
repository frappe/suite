import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'

import PivotFieldPicker from './PivotFieldPicker.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Combobox')),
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

function mount(render: () => ReturnType<typeof h>) {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
}

const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

function type(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('PivotFieldPicker', () => {
  async function openPicker(fields = ['Region', 'Product', 'Revenue']) {
    const onSelect = vi.fn()
    const onOpened = vi.fn()
    const onClosed = vi.fn()
    mount(() =>
      h(
        PivotFieldPicker,
        { fields, onSelect, onOpened, onClosed },
        {
          default: ({ isOpen }: { isOpen: boolean }) => h('button', { 'data-open': isOpen }, 'Add'),
        },
      ),
    )
    await settle()
    document.querySelector<HTMLButtonElement>('button[data-open]')!.click()
    await settle()
    return { onSelect, onOpened, onClosed }
  }
  const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]
  const search = () => document.querySelector<HTMLInputElement>('[role="combobox"], input')!

  it('lists the fields as options of a searchable listbox', async () => {
    const { onOpened } = await openPicker()
    expect(onOpened).toHaveBeenCalledOnce()
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    expect(options().map((o) => o.textContent?.trim())).toEqual(['Region', 'Product', 'Revenue'])
    expect(document.activeElement).toBe(search())
  })

  it('filters as you type and picks the first match with Enter', async () => {
    const { onSelect, onClosed } = await openPicker()
    type(search(), 'rev')
    await settle()
    expect(options().map((o) => o.textContent?.trim())).toEqual(['Revenue'])
    key(search(), 'Enter')
    await settle()
    expect(onSelect).toHaveBeenCalledWith('Revenue')
    expect(onClosed).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(document.querySelector('button[data-open]'))
  })

  it('moves through the list with the arrow keys', async () => {
    const { onSelect } = await openPicker()
    type(search(), 'r')
    await settle()
    const second = options()[1]!.textContent?.trim()
    key(search(), 'ArrowDown')
    await settle()
    key(search(), 'Enter')
    await settle()
    expect(onSelect).toHaveBeenCalledWith(second)
  })

  it('picks a field by click and can be opened again for another', async () => {
    const { onSelect } = await openPicker()
    options()[1]!.click()
    await settle()
    expect(onSelect).toHaveBeenLastCalledWith('Product')
    document.querySelector<HTMLButtonElement>('button[data-open]')!.click()
    await settle()
    options()[1]!.click()
    await settle()
    expect(onSelect).toHaveBeenLastCalledWith('Product')
    expect(onSelect).toHaveBeenCalledTimes(2)
  })
})
