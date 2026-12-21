import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import ImportLocationDialog from './ImportLocationDialog.vue'

vi.mock('frappe-ui', () => {
  const Dialog = defineComponent({
    props: { open: Boolean },
    emits: ['update:open'],
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', { role: 'dialog' }, [slots.default?.(), slots.actions?.()]) : null,
  })
  const Button = defineComponent({
    props: { label: { type: String, default: '' } },
    emits: ['click'],
    setup:
      (props, { emit }) =>
      () =>
        h('button', { onClick: () => emit('click') }, props.label),
  })
  type Option = { value: string; label: string; disabled: boolean }
  const FormControl = defineComponent(
    (props: { modelValue: string; options: Option[] }, { emit }) =>
      () =>
        h(
          'select',
          {
            value: props.modelValue,
            onChange: (e: Event) => {
              if (e.target instanceof HTMLSelectElement) emit('update:modelValue', e.target.value)
            },
          },
          props.options.map((o) => h('option', { value: o.value, disabled: o.disabled }, o.label)),
        ),
    { props: ['modelValue', 'options'], emits: ['update:modelValue'] },
  )
  const FormLabel = defineComponent({
    props: { label: String },
    setup: (props) => () => h('label', props.label),
  })
  return { Dialog, Button, FormControl, FormLabel }
})

vi.mock('reka-ui', () => ({
  DialogDescription: defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h('p', slots.default?.()),
  }),
}))

type Asker = { ask: (file: { name: string; sheets: number }) => Promise<string | null> }

let unmount: (() => void) | null = null
afterEach(() => {
  unmount?.()
  document.body.innerHTML = ''
})

function mounted(): Asker {
  const dialog = ref<Asker | null>(null)
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(ImportLocationDialog, { ref: dialog }) })
  app.mount(root)
  unmount = () => app.unmount()
  return { ask: (file) => dialog.value!.ask(file) }
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label)!

describe('ImportLocationDialog', () => {
  it('answers the picked place, inserting new sheets unless told otherwise', async () => {
    const dialog = mounted()
    const asked = dialog.ask({ name: 'sales.csv', sheets: 1 })
    await nextTick()
    expect(document.body.textContent).toContain('sales.csv')
    const select = document.querySelector('select')!
    expect(select.value).toBe('insert')
    select.value = 'append'
    select.dispatchEvent(new Event('change'))
    await nextTick()
    button('Import data').click()
    expect(await asked).toBe('append')
  })

  it('answers nothing when cancelled', async () => {
    const dialog = mounted()
    const asked = dialog.ask({ name: 'book.xlsx', sheets: 3 })
    await nextTick()
    const disabled = [...document.querySelectorAll('option')].filter((o) => o.disabled)
    expect(disabled.map((o) => o.value)).toEqual(['replaceTab', 'append', 'atCell'])
    button('Cancel').click()
    expect(await asked).toBeNull()
  })
})
