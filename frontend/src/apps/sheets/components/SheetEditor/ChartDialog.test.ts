import { useChartTokens } from 'frappe-ui/charts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import { chartProps } from '../../engine/chart-data'
import { CHART_PALETTES } from '../../engine/charts'
import ChartDialog from './ChartDialog.vue'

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
    props: { label: String },
    setup:
      (props, { slots }) =>
      () =>
        h('button', [props.label ?? slots.default?.()]),
  }),
  Combobox: defineComponent({
    props: { modelValue: String },
    setup: (props) => () => h('span', { 'data-combobox': props.modelValue }),
  }),
  FormControl: defineComponent({
    props: { modelValue: null, type: String, label: String, options: Array },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        props.type === 'checkbox'
          ? h('input', {
              type: 'checkbox',
              'data-label': props.label,
              checked: !!props.modelValue,
              onChange: (e: Event) => {
                if (e.target instanceof HTMLInputElement)
                  emit('update:modelValue', e.target.checked)
              },
            })
          : h('input', { value: props.modelValue }),
  }),
}))
vi.mock('./ChartView.vue', () => ({ __esModule: true, default: { render: () => null } }))
vi.mock('./ColorPicker.vue', () => ({
  default: defineComponent({
    props: { modelValue: String, title: String },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        h('button', {
          'data-picker': props.title,
          'data-value': props.modelValue,
          onClick: () => emit('update:modelValue', '#123456'),
        }),
  }),
}))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

const FRUIT = ['Apple', 'Banana', 'Cherry', 'Date', 'Elder']
const HEADERLESS = FRUIT.map((f, i) => [String((i + 1) * 10), f])
const WITH_HEADER = [['Score', 'Fruit'], ...HEADERLESS]

async function openDialog(displays: string[][]) {
  const open = ref(false)
  const confirmed: Array<Record<string, unknown>> = []
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () =>
      h(ChartDialog, {
        modelValue: open.value,
        'onUpdate:modelValue': (v: boolean) => (open.value = v),
        readRange: async () => ({ displays, numFmts: null }),
        usedExtent: () => null,
        currentSheet: 'Sheet1',
        initialRange: `A1:B${displays.length}`,
        onConfirm: (c: Record<string, unknown>) => confirmed.push(c),
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  open.value = true
  const settle = async () => {
    for (let i = 0; i < 5; i++) await nextTick()
  }
  await settle()
  const headerBox = () =>
    root.querySelector<HTMLInputElement>('input[data-label="First row is header"]')!
  return {
    root,
    settle,
    headerBox,
    xAxis: () => root.querySelector('[data-combobox]')?.getAttribute('data-combobox'),
    async toggleHeader() {
      headerBox().click()
      await settle()
    },
    insert() {
      ;[...root.querySelectorAll('button')].find((b) => b.textContent === 'Insert chart')!.click()
      return confirmed.at(-1)!
    },
  }
}

describe('a new chart guesses the shape of its data', () => {
  it('reads data without a header row as data, with the text column on X', async () => {
    const d = await openDialog(HEADERLESS)
    expect(d.headerBox().checked).toBe(false)
    expect(d.xAxis()).toBe('1')
    const config = d.insert()
    expect(config).toMatchObject({ hasHeader: false, encoding: { x: 1, y: [0] } })
    const chart = chartProps(config, HEADERLESS)
    if (chart.kind !== 'bar') throw new Error(`drew ${chart.kind}`)
    const p = chart.props
    expect(p.data.map((r) => r[p.x])).toEqual(FRUIT)
    expect(p.data.map((r) => r[p.y[0]!])).toEqual([10, 20, 30, 40, 50])
  })

  it('reads a text first row over numbers as the header', async () => {
    const d = await openDialog(WITH_HEADER)
    expect(d.headerBox().checked).toBe(true)
    expect(d.insert()).toMatchObject({ hasHeader: true, encoding: { x: 1, y: [0] } })
  })

  it('keeps the header box as the user sets it', async () => {
    const d = await openDialog(HEADERLESS)
    await d.toggleHeader()
    expect(d.headerBox().checked).toBe(true)
    expect(d.insert()).toMatchObject({ hasHeader: true })
  })
})

describe('series colours', () => {
  const swatch = (d) =>
    d.root.querySelector<HTMLButtonElement>('.cd-series-color [data-picker]')!.dataset.value
  const chips = (d) => [...d.root.querySelectorAll<HTMLButtonElement>('.cd-palette')]
  const pick = async (d, i: number) => {
    chips(d)[i]!.click()
    await d.settle()
  }

  it("show frappe-ui's colours until a scheme is picked", async () => {
    const d = await openDialog(WITH_HEADER)
    const { tokens } = useChartTokens(ref())
    await vi.waitFor(() => expect(swatch(d)).toBe(tokens.value.categorical[0]))
    expect(chips(d)[0]!.classList).toContain('cd-palette--active')
    expect(d.insert().options).not.toHaveProperty('colorScheme', expect.anything())
  })

  it('keep a picked scheme', async () => {
    const d = await openDialog(WITH_HEADER)
    await pick(d, 2)
    expect(swatch(d)).toBe(CHART_PALETTES[1]!.colors[0])
    expect(chips(d)[0]!.classList).not.toContain('cd-palette--active')
    expect(d.insert()).toHaveProperty(['options', 'colorScheme'], CHART_PALETTES[1]!.colors)
  })

  it('go back to the default from the first swatch', async () => {
    const d = await openDialog(WITH_HEADER)
    await pick(d, 2)
    await pick(d, 0)
    expect(d.insert().options).not.toHaveProperty('colorScheme', expect.anything())
  })

  it('are picked with the Sheets ColorPicker and land in the chart colours', async () => {
    const d = await openDialog(WITH_HEADER)
    expect(d.root.querySelector('input[type="color"]')).toBeNull()
    await vi.waitFor(() => expect(swatch(d)).toMatch(/^#[0-9a-f]{6}$/i))
    const picker = d.root.querySelector<HTMLButtonElement>('.cd-series-color [data-picker]')!
    expect(picker.dataset.picker).toBe('Score colour')
    picker.click()
    await d.settle()
    expect(d.insert()).toHaveProperty(['options', 'colorScheme', 0], '#123456')
  })
})
