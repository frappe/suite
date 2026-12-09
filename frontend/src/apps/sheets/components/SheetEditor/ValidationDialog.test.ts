import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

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
  const stubs = { ...actual, Dialog }
  return new Proxy(stubs, {
    get: (target, key: string) => (key in target ? target[key] : Stub),
    has: () => true,
  })
})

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
