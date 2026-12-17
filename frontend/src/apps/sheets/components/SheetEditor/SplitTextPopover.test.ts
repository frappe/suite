import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import SplitTextPopover from './SplitTextPopover.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dropdown')),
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
