import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import ValidationDialog, { type ValidationRule } from './ValidationDialog.vue'

vi.mock('frappe-ui', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const Dialog = defineComponent({
    props: { open: Boolean },
    setup:
      (props, { slots }) =>
      () =>
        h(DialogRoot, { open: props.open }, () =>
          h(DialogPortal, () =>
            h(DialogContent, () => [
              h(DialogTitle, () => 'Data validation'),
              slots.default?.(),
              slots.actions?.(),
            ]),
          ),
        ),
  })
  const Stub = defineComponent({ inheritAttrs: false, render: () => h('div') })
  const stubs = {
    ...actual,
    ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
    ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
    ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
    ...(await import('../../../../../../node_modules/frappe-ui/src/components/Tooltip')),
    Dialog,
  }
  return new Proxy(stubs, {
    get: (target, key: string) => (key in target ? target[key] : Stub),
    has: () => true,
  })
})

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.innerHTML = ''
})

type Opener = { open: (rule: ValidationRule | null, hasRule?: boolean) => void }

async function openWith(rule: ValidationRule | null, hasRule?: boolean) {
  const dialog = ref<Opener | null>(null)
  const onRemove = vi.fn()
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ render: () => h(ValidationDialog, { ref: dialog, onRemove }) })
  app.use(translationPlugin)
  app.mount(root)
  unmount = () => app.unmount()
  dialog.value!.open(rule, hasRule)
  for (let i = 0; i < 3; i++) await nextTick()
  const buttons = [...document.body.querySelectorAll('button')]
  const labels = buttons.map((b) => b.textContent?.trim())
  return { labels, buttons, onRemove }
}

describe('ValidationDialog', () => {
  it('offers no Remove rule when the selected cells have no rule', async () => {
    const { labels } = await openWith(null, false)
    expect(labels).toContain('Apply')
    expect(labels).not.toContain('Remove rule')
  })

  it('offers no Remove rule when inserting a new checkbox or dropdown', async () => {
    const { labels } = await openWith({ type: 'checkbox' }, false)
    expect(labels).not.toContain('Remove rule')
  })

  it('offers Remove rule when the selected cells have a rule, and removes it', async () => {
    const { labels, buttons, onRemove } = await openWith(
      { type: 'list', options: ['Yes', 'No'] },
      true,
    )
    buttons[labels.indexOf('Remove rule')]!.click()
    expect(onRemove).toHaveBeenCalledOnce()
  })
})

describe('ValidationDialog list items', () => {
  const itemInputs = () => [
    ...document.body.querySelectorAll<HTMLInputElement>('input[placeholder="Item"]'),
  ]
  const values = () => itemInputs().map((i) => i.value)
  const settle = async () => {
    for (let i = 0; i < 3; i++) await nextTick()
  }
  const byName = (name: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    )

  it('adds a row after the current one on Enter and focuses it', async () => {
    await openWith({ type: 'list', options: ['Yes', 'No'] }, true)
    const first = itemInputs()[0]!
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    expect(values()).toEqual(['Yes', '', 'No'])
    expect(document.activeElement).toBe(itemInputs()[1])
  })

  it('splits pasted text into one row per item', async () => {
    await openWith(null, false)
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'Red, Green\nBlue' } })
    itemInputs()[0]!.dispatchEvent(paste)
    await settle()
    expect(paste.defaultPrevented).toBe(true)
    expect(values()).toEqual(['Red', 'Green', 'Blue'])
  })

  const openCustomColour = async () => {
    document.body.querySelector<HTMLButtonElement>('.sn-vd-swatch')!.click()
    for (let i = 0; i < 5; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return document.body.querySelector<HTMLInputElement>('input[type="color"]')!.value
  }

  it("opens Custom colour at an automatic item's chip tint, light and dark", async () => {
    const root = document.documentElement
    try {
      root.style.setProperty('--surface-red-2', 'oklch(0.947 0.026 17.626)')
      await openWith({ type: 'list', options: ['Yes', 'No'] }, true)
      expect(await openCustomColour()).toBe('#ffe7e7')
      unmount?.()
      document.body.innerHTML = ''

      root.style.setProperty('--surface-red-2', 'oklch(0.333 0.082 22.544)')
      await openWith({ type: 'list', options: ['Yes', 'No'] }, true)
      expect(await openCustomColour()).toBe('#592222')
    } finally {
      root.style.removeProperty('--surface-red-2')
    }
  })

  it('opens Custom colour at a picked item colour', async () => {
    await openWith({ type: 'list', options: ['Yes'], colors: { Yes: '#12ab34' } }, true)
    expect(await openCustomColour()).toBe('#12ab34')
  })

  it('removes a row and adds one from the buttons', async () => {
    await openWith({ type: 'list', options: ['A', 'B'] }, true)
    byName('Remove item')[0]!.click()
    await settle()
    expect(values()).toEqual(['B'])
    byName('Add item')[0]!.click()
    await settle()
    expect(values()).toEqual(['B', ''])
    expect(document.activeElement).toBe(itemInputs()[1])
  })
})
