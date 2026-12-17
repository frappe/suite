import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import AskBar from './AskBar.vue'
import PivotFieldPicker from './PivotFieldPicker.vue'
import SplitTextPopover from './SplitTextPopover.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Badge')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Combobox')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dropdown')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Spinner')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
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

describe('SplitTextPopover', () => {
  async function openSplit(selected = 'auto') {
    const on = { onChoose: vi.fn(), onApply: vi.fn(), onCancel: vi.fn() }
    const open = ref(true)
    mount(() =>
      h(SplitTextPopover, { open: open.value, anchor: { x: 10, y: 20 }, selected, ...on }),
    )
    await settle()
    return { ...on, open }
  }
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  const byText = (text: string) => items().find((el) => el.textContent?.includes(text))!

  it('shows the separators as a menu with the current one selected', async () => {
    await openSplit('comma')
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    const labels = items().map((el) => el.textContent?.trim())
    for (const l of ['Detect automatically', 'Comma', 'Semicolon', 'Period', 'Space', 'Tab'])
      expect(labels).toContain(l)
    expect(byText('Comma').getAttribute('data-state')).toBe('checked')
    expect(byText('Semicolon').getAttribute('data-state')).not.toBe('checked')
  })

  it('previews a separator on click and stays open', async () => {
    const { onChoose, onCancel } = await openSplit()
    byText('Semicolon').click()
    await settle()
    expect(onChoose).toHaveBeenCalledWith('semicolon')
    expect(onCancel).not.toHaveBeenCalled()
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
  })

  it('previews a separator chosen with the keyboard', async () => {
    const { onChoose } = await openSplit()
    const tab = byText('Tab')
    tab.focus()
    key(tab, 'Enter')
    await settle()
    expect(onChoose).toHaveBeenCalledWith('tab')
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
  })

  it('previews a custom separator as it is typed, and goes back to auto when cleared', async () => {
    const { onChoose } = await openSplit()
    const input = document.querySelector<HTMLInputElement>('[role="menu"] input')!
    input.focus()
    type(input, '::')
    await settle()
    expect(onChoose).toHaveBeenLastCalledWith({ kind: 'custom', value: '::' })
    expect(document.activeElement).toBe(input)
    type(input, '')
    await settle()
    expect(onChoose).toHaveBeenLastCalledWith('auto')
  })

  it('lets a space be typed into the custom separator', async () => {
    const { onChoose } = await openSplit()
    const input = document.querySelector<HTMLInputElement>('[role="menu"] input')!
    input.focus()
    expect(key(input, ' ')).toBe(true)
    expect(key(input, 'a')).toBe(true)
    await settle()
    expect(onChoose).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input)
  })

  it('applies and cancels', async () => {
    const { onApply, onCancel } = await openSplit()
    byText('Apply').click()
    await settle()
    expect(onApply).toHaveBeenCalledOnce()
    byText('Cancel').click()
    await settle()
    expect(onCancel).toHaveBeenCalled()
  })

  it('cancels on Escape', async () => {
    const { onCancel, onApply } = await openSplit()
    const first = items()[0]!
    first.focus()
    key(first, 'Escape')
    await settle()
    expect(onCancel).toHaveBeenCalledOnce()
    expect(onApply).not.toHaveBeenCalled()
  })

  it('renders nothing while closed', async () => {
    const { open } = await openSplit()
    open.value = false
    await settle()
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })
})

describe('AskBar', () => {
  async function mountBar(props: Record<string, unknown> = {}) {
    const on = { onSubmit: vi.fn(), onClose: vi.fn(), onKeep: vi.fn(), onUndo: vi.fn() }
    mount(() => h(AskBar, { selectionLabel: 'A1:B3', ...props, ...on }))
    await settle()
    return on
  }
  const input = () => document.querySelector<HTMLInputElement>('input')!
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    )!

  it('focuses the question box and submits it with Enter or Ask', async () => {
    const on = await mountBar()
    expect(document.activeElement).toBe(input())
    type(input(), '  sum each column  ')
    await settle()
    key(input(), 'Enter')
    expect(on.onSubmit).toHaveBeenLastCalledWith('sum each column')
    button('Ask').click()
    expect(on.onSubmit).toHaveBeenCalledTimes(2)
  })

  it('does not submit an empty question', async () => {
    const on = await mountBar()
    key(input(), 'Enter')
    expect(on.onSubmit).not.toHaveBeenCalled()
  })

  it('closes from the close button and from Escape', async () => {
    const on = await mountBar()
    button('Close').click()
    expect(on.onClose).toHaveBeenCalledOnce()
    key(input(), 'Escape')
    expect(on.onClose).toHaveBeenCalledTimes(2)
  })

  it('offers keep and undo after an answer was applied', async () => {
    const on = await mountBar({ pending: { count: 3 } })
    expect(document.body.textContent).toContain('Applied to 3 cells.')
    button('Keep').click()
    button('Undo').click()
    expect(on.onKeep).toHaveBeenCalledOnce()
    expect(on.onUndo).toHaveBeenCalledOnce()
  })

  it('disables the question box while busy', async () => {
    await mountBar({ busy: true })
    expect(input().disabled).toBe(true)
  })
})
