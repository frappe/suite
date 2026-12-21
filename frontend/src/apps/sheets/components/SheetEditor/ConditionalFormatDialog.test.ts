import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'
import { setCatalog } from '@/platform/translation/translate'

import ConditionalFormatDialog from './ConditionalFormatDialog.vue'

vi.mock('reka-ui', async (original) => ({
  ...(await original<object>()),
  DialogDescription: { render: () => null },
}))

vi.mock('frappe-ui', () => ({
  FormLabel: defineComponent({
    props: { label: String },
    setup: (props) => () => h('label', props.label),
  }),
  ErrorMessage: defineComponent({
    props: { message: null },
    setup: (props) => () => (props.message ? h('p', { role: 'alert' }, props.message) : null),
  }),
  Dialog: defineComponent({
    props: { open: Boolean },
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', [slots.default?.(), slots.actions?.()]) : null,
  }),
  Button: defineComponent({
    props: { label: String, variant: String, theme: String },
    setup:
      (props, { slots, attrs }) =>
      () =>
        h('button', { ...attrs, 'data-frappe-button': props.variant ?? '' }, [
          props.label ?? slots.default?.(),
        ]),
  }),
  FormControl: defineComponent({
    props: { modelValue: null },
    setup: () => () => h('input'),
  }),
}))

vi.mock('./ColorPicker.vue', () => ({
  default: defineComponent({
    props: { title: String, defaultLabel: String },
    emits: ['update:modelValue'],
    setup:
      (props, { slots, emit }) =>
      () =>
        h('div', { 'data-picker': props.title, 'data-default-label': props.defaultLabel }, [
          slots.trigger?.({ toggle: () => {}, open: false }),
          h('button', { class: 'pick-none', onClick: () => emit('update:modelValue', '') }),
        ]),
  }),
}))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

const RULE = {
  id: 7,
  range: { r0: 0, c0: 0, r1: 4, c1: 0 },
  condition: { type: 'gt', value: '5' },
  format: { color: '#dc2626' },
}

async function openDialog() {
  const dialog = ref<{ open: (id: number | null) => void } | null>(null)
  const root = document.createElement('div')
  document.body.append(root)
  const condFormat = {
    getRules: () => [RULE],
    addRule: () => {},
    updateRule: () => {},
    removeRule: () => {},
  }
  const app = createApp({
    setup: () => () =>
      h(ConditionalFormatDialog, { ref: dialog, condFormat, currentSheet: 'Sheet1' }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  dialog.value?.open(null)
  await nextTick()
  return root
}

const underline = (root: HTMLElement, title: string) =>
  root.querySelector<HTMLElement>(`[data-picker="${title}"] .sn-swatch-underline`)

describe('ConditionalFormatDialog', () => {
  it('draws the Default text swatch and the Default fill swatch with theme tokens', async () => {
    const root = await openDialog()
    expect(underline(root, 'Text colour')?.style.background).toBe('var(--ink-gray-7)')

    root.querySelector<HTMLButtonElement>('[data-picker="Fill colour"] .pick-none')?.click()
    await nextTick()
    expect(underline(root, 'Fill colour')?.style.background).toBe('var(--surface-base)')
  })

  it('translates the Default text and Default fill reset labels', async () => {
    setCatalog({
      'Default text color': 'Couleur de texte par défaut',
      'Default fill': 'Remplissage par défaut',
    })
    try {
      const root = await openDialog()
      const label = (title: string) =>
        root.querySelector<HTMLElement>(`[data-picker="${title}"]`)?.dataset.defaultLabel
      expect(label('Text colour')).toBe('Couleur de texte par défaut')
      expect(label('Fill colour')).toBe('Remplissage par défaut')
    } finally {
      setCatalog({})
    }
  })

  it('shows swatch glyphs as lucide icons', async () => {
    const root = await openDialog()
    expect(root.querySelector('[data-picker="Text colour"] .lucide-type')).not.toBeNull()
    expect(root.querySelector('[data-picker="Fill colour"] .lucide-droplet')).not.toBeNull()
  })

  it('lists each rule as a frappe-ui Button that opens the rule', async () => {
    const root = await openDialog()
    const pick = root.querySelector<HTMLButtonElement>('.sn-cf-rule-row button')
    expect(pick?.dataset.frappeButton).toBe('outline')
    expect(pick?.textContent).toContain('A1:A5')
    expect(root.textContent).not.toContain('Delete')
    pick?.click()
    await nextTick()
    expect(root.textContent).toContain('Delete')
  })
})
