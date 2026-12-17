import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'

import AskBar from './AskBar.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Badge')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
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
