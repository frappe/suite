import { useChartTokens } from 'frappe-ui/charts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import { chartProps } from '../../engine/chart-data'
import { CHART_PALETTES, type ChartConfig, type ChartType } from '../../engine/charts'
import ChartDialog from './ChartDialog.vue'

vi.mock('reka-ui', async (original) => ({
  ...(await original<object>()),
  DialogDescription: { render: () => null },
}))

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Checkbox')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Switch')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TabButtons')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Tabs')),
  Dialog: defineComponent({
    props: { open: Boolean },
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', [slots.default?.(), slots.actions?.()]) : null,
  }),
  Combobox: defineComponent({
    props: { modelValue: String, label: String },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        h('label', [
          props.label,
          h('input', {
            'data-combobox': props.modelValue,
            onInput: (e: Event) => {
              if (e.target instanceof HTMLInputElement) emit('update:modelValue', e.target.value)
            },
          }),
        ]),
  }),
}))
vi.mock('./ChartView.vue', () => ({
  __esModule: true,
  default: defineComponent({
    props: { config: Object, matrix: Array },
    setup: (props) => () => h('output', JSON.stringify(props.config)),
  }),
}))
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
afterEach(async () => {
  await vi.dynamicImportSettled()
  cleanup?.()
})

const FRUIT = ['Apple', 'Banana', 'Cherry', 'Date', 'Elder']
const HEADERLESS = FRUIT.map((f, i) => [String((i + 1) * 10), f])
const WITH_HEADER = [['Score', 'Fruit'], ...HEADERLESS]
const SALES = [
  ['Month', 'Region', 'Revenue', 'Cost'],
  ['Jan', 'North', '120', '80'],
  ['Feb', 'South', '150', '90'],
]

async function openDialog(displays: string[][], existingConfig: ChartConfig | null = null) {
  const open = ref(false)
  const confirmed: Array<Record<string, unknown>> = []
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () =>
      h(ChartDialog, {
        modelValue: open.value,
        'onUpdate:modelValue': (v: boolean) => (open.value = v),
        readRange: async (
          _sheet: string,
          r: { r0: number; c0: number; r1: number; c1: number },
        ) => ({
          displays: displays.slice(r.r0, r.r1 + 1).map((row) => row.slice(r.c0, r.c1 + 1)),
          numFmts: null,
        }),
        usedExtent: () => null,
        currentSheet: 'Sheet1',
        initialRange: `A1:${'ABCD'[displays[0]!.length - 1]}${displays.length}`,
        chartId: existingConfig?.id ?? '',
        existingConfig,
        onConfirm: (c: Record<string, unknown>) => confirmed.push(c),
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const settle = async () => {
    await vi.dynamicImportSettled()
    for (let i = 0; i < 5; i++) await nextTick()
  }
  const reopen = async () => {
    open.value = false
    await settle()
    open.value = true
    await settle()
  }
  await reopen()

  const button = (name: string) => {
    const found = [...root.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
    )
    if (!found) throw new Error(`no "${name}" button`)
    return found
  }
  const field = (label: string) => {
    const l = [...root.querySelectorAll('label')].find((el) => el.textContent?.trim() === label)
    return l ? (l.control ?? root.querySelector<HTMLElement>(`#${l.htmlFor}`)) : null
  }
  const press = async (el: HTMLElement | null) => {
    if (!el) throw new Error('nothing to press')
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    el.click()
    await settle()
  }
  return {
    root,
    settle,
    reopen,
    button,
    press: (name: string) => press(button(name)),
    toggle: (label: string) => press(field(label)),
    has: (label: string) => !!field(label),
    isOn: (label: string) => {
      const el = field(label)
      return el instanceof HTMLInputElement
        ? el.checked
        : el?.getAttribute('aria-checked') === 'true'
    },
    async type(label: string, value: string) {
      const el = field(label) ?? root.querySelector(`[aria-label="${label}"]`)
      if (!(el instanceof HTMLInputElement)) throw new Error(`no "${label}" text field`)
      el.value = value
      el.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
    },
    async leave(label: string) {
      field(label)?.dispatchEvent(new FocusEvent('blur'))
      await settle()
    },
    async enter(label: string) {
      field(label)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
    },
    async choose(label: string, option: string) {
      field(label)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (el) => el.textContent?.trim() === option,
      )
      if (!item) throw new Error(`no "${option}" option`)
      item.focus()
      item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
    },
    text: (label: string) => {
      const el = field(label)
      return el instanceof HTMLInputElement ? el.value : undefined
    },
    tab: () => root.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim(),
    chartType: () =>
      root.querySelector('[aria-label="Chart type"] [aria-checked="true"]')?.textContent?.trim(),
    xAxis: () => root.querySelector('[data-combobox]')?.getAttribute('data-combobox'),
    preview: () => JSON.parse(root.querySelector('output')?.textContent || 'null'),
    confirm(name = 'Insert chart') {
      button(name).click()
      return confirmed.at(-1)!
    },
  }
}

describe('a new chart guesses the shape of its data', () => {
  it('reads data without a header row as data, with the text column on X', async () => {
    const d = await openDialog(HEADERLESS)
    expect(d.isOn('First row is header')).toBe(false)
    expect(d.xAxis()).toBe('1')
    const config = d.confirm()
    expect(config).toMatchObject({ hasHeader: false, encoding: { x: 1, y: [0] } })
    const chart = chartProps(config, HEADERLESS)
    if (chart.kind !== 'bar') throw new Error(`drew ${chart.kind}`)
    const p = chart.props
    expect(p.data.map((r) => r[p.x])).toEqual(FRUIT)
    expect(p.data.map((r) => r[p.y[0]!])).toEqual([10, 20, 30, 40, 50])
  })

  it('reads a text first row over numbers as the header', async () => {
    const d = await openDialog(WITH_HEADER)
    expect(d.isOn('First row is header')).toBe(true)
    expect(d.confirm()).toMatchObject({ hasHeader: true, encoding: { x: 1, y: [0] } })
  })

  it('keeps the header box as the user sets it', async () => {
    const d = await openDialog(HEADERLESS)
    await d.toggle('First row is header')
    expect(d.isOn('First row is header')).toBe(true)
    expect(d.confirm()).toMatchObject({ hasHeader: true })
  })
})

describe('Setup and Customize', () => {
  it('split the settings: the data in Setup, the look in Customize', async () => {
    const d = await openDialog(SALES)
    const setup = ['Data range', 'First row is header', 'X axis', 'Select all', 'Combine rows']
    const customize = ['Title', 'Legend', 'Data labels', 'Grid lines', 'Stacked']
    const shown = () => [...setup, ...customize].filter((label) => d.has(label))

    expect(d.tab()).toBe('Setup')
    expect(shown()).toEqual(setup)
    await d.press('Customize')
    expect(d.tab()).toBe('Customize')
    expect(shown()).toEqual(customize)
  })

  it.each<[ChartType, string, string[]]>([
    ['line', 'Line', ['Legend', 'Data labels', 'Grid lines', 'Smooth curves']],
    ['bar', 'Bar', ['Legend', 'Data labels', 'Grid lines', 'Stacked']],
    ['pie', 'Pie', ['Data labels']],
    ['area', 'Area', ['Legend', 'Data labels', 'Grid lines', 'Smooth curves', 'Stacked']],
    ['scatter', 'Scatter', ['Legend', 'Data labels', 'Grid lines']],
  ])('offer a %s chart its own display settings', async (type, name, expected) => {
    const d = await openDialog(SALES)
    await d.press(name)
    await d.press('Customize')
    const all = ['Legend', 'Data labels', 'Grid lines', 'Smooth curves', 'Stacked']
    expect(all.filter((label) => d.has(label))).toEqual(expected)
    expect(d.confirm()).toMatchObject({ chartType: type })
  })

  it('show every change in the preview, and save what the preview shows', async () => {
    const d = await openDialog(SALES)
    expect(d.preview()).toMatchObject({ chartType: 'bar', encoding: { x: 0, y: [2, 3] } })

    await d.press('Area')
    expect(d.preview()).toMatchObject({ chartType: 'area' })
    await d.toggle('Cost')
    expect(d.preview()).toMatchObject({ encoding: { x: 0, y: [2] } })
    await d.type('X axis', '1')
    expect(d.preview()).toMatchObject({ encoding: { x: 1, y: [2] } })
    await d.toggle('First row is header')
    expect(d.preview()).toMatchObject({ hasHeader: false })

    await d.press('Customize')
    await d.type('Title', 'Sales')
    expect(d.preview()).toMatchObject({ title: 'Sales' })
    for (const [label, option, value] of [
      ['Legend', 'showLegend', false],
      ['Data labels', 'dataLabels', false],
      ['Grid lines', 'gridLines', false],
      ['Smooth curves', 'smooth', true],
      ['Stacked', 'stacked', true],
    ] as const) {
      await d.toggle(label)
      expect(d.preview().options).toHaveProperty(option, value)
    }
    await d.press('Ocean')
    expect(d.preview().options.colorScheme).toEqual(CHART_PALETTES[1]!.colors)

    expect(d.confirm()).toEqual({
      id: undefined,
      sourceSheet: 'Sheet1',
      sourceRange: 'A1:D3',
      chartType: 'area',
      title: 'Sales',
      hasHeader: false,
      encoding: { x: 1, y: [2] },
      options: {
        showLegend: false,
        dataLabels: false,
        gridLines: false,
        smooth: true,
        stacked: true,
        aggregate: 'none',
        colorScheme: CHART_PALETTES[1]!.colors,
      },
    })
  })

  it('combine rows the way that is picked', async () => {
    const d = await openDialog(SALES)
    await d.choose('Combine rows', 'Average')
    expect(d.preview().options.aggregate).toBe('avg')
    expect(d.root.textContent).toContain('Rows sharing the same X value are grouped')
    expect(d.confirm()).toHaveProperty(['options', 'aggregate'], 'avg')
  })

  it.each<[string, (d: Awaited<ReturnType<typeof openDialog>>) => Promise<void>]>([
    ['Enter', (d) => d.enter('Data range')],
    ['leaving the field', (d) => d.leave('Data range')],
    ['Detect', (d) => d.press('Detect')],
  ])('read a new data range on %s', async (_how, commit) => {
    const d = await openDialog(SALES)
    await d.type('Data range', 'A1:C3')
    await commit(d)
    expect([d.has('Revenue'), d.has('Cost')]).toEqual([true, false])
    expect(d.preview()).toMatchObject({ encoding: { x: 0, y: [2] } })
    expect(d.confirm()).toMatchObject({ sourceRange: 'A1:C3', encoding: { x: 0, y: [2] } })
  })

  it('say so when a data range cannot be read, and hold back Insert', async () => {
    const d = await openDialog(SALES)
    await d.type('Data range', 'nonsense')
    await d.enter('Data range')
    expect(d.root.textContent).toContain('Could not read range.')
    expect(d.button('Insert chart').disabled).toBe(true)
  })

  it('pick series by hand, by filter, all at once or numbers only', async () => {
    const d = await openDialog(SALES)
    const series = () => d.preview()?.encoding.y ?? []
    await d.toggle('Select all')
    expect(series()).toEqual([1, 2, 3])
    await d.toggle('Select all')
    expect(series()).toEqual([])
    expect(d.root.textContent).toContain('Pick a series to see the chart')
    await d.press('Numeric only')
    expect(series()).toEqual([2, 3])
    await d.type('Filter columns', 'reg')
    expect(d.has('Revenue')).toBe(false)
    await d.toggle('Select visible')
    expect(series()).toEqual([1, 2, 3])
  })

  it('open on Setup with nothing left over from the last chart', async () => {
    const d = await openDialog(SALES)
    await d.type('Filter columns', 'cost')
    await d.press('Customize')
    await d.type('Title', 'Old')
    await d.reopen()
    expect(d.tab()).toBe('Setup')
    expect(d.has('Revenue')).toBe(true)
    expect(d.confirm()).toMatchObject({ title: '' })
  })
})

describe('editing a chart', () => {
  const SAVED: ChartConfig = {
    id: 'chart_1',
    sourceSheet: 'Sheet1',
    sourceRange: 'A1:D3',
    chartType: 'line',
    title: 'Sales',
    hasHeader: true,
    encoding: { x: 0, y: [3] },
    options: {
      showLegend: false,
      dataLabels: false,
      gridLines: false,
      smooth: true,
      stacked: false,
      aggregate: 'sum',
      colorScheme: CHART_PALETTES[2]!.colors,
    },
  }

  it('shows its settings in both tabs and saves them unchanged', async () => {
    const d = await openDialog(SALES, SAVED)
    expect(d.chartType()).toBe('Line')
    expect(d.text('Data range')).toBe('A1:D3')
    expect([d.isOn('Revenue'), d.isOn('Cost')]).toEqual([false, true])
    await d.press('Customize')
    expect(d.text('Title')).toBe('Sales')
    expect([d.isOn('Legend'), d.isOn('Smooth curves')]).toEqual([false, true])
    expect(d.button('Forest').getAttribute('aria-pressed')).toBe('true')
    expect(d.confirm('Update chart')).toEqual(SAVED)
  })
})

describe('series colours', () => {
  type Opened = Awaited<ReturnType<typeof openDialog>>
  const picker = (d: Opened) => d.root.querySelector<HTMLButtonElement>('[data-picker]')!
  const isPicked = (d: Opened, name: string) => d.button(name).getAttribute('aria-pressed')
  const openColours = async () => {
    const d = await openDialog(WITH_HEADER)
    await d.press('Customize')
    return d
  }

  it("show frappe-ui's colours until a scheme is picked", async () => {
    const d = await openColours()
    const { tokens } = useChartTokens(ref())
    await vi.waitFor(() => expect(picker(d).dataset.value).toBe(tokens.value.categorical[0]))
    expect(isPicked(d, 'Default')).toBe('true')
    expect(d.confirm().options).not.toHaveProperty('colorScheme', expect.anything())
  })

  it('keep a picked scheme', async () => {
    const d = await openColours()
    await d.press('Ocean')
    expect(picker(d).dataset.value).toBe(CHART_PALETTES[1]!.colors[0])
    expect([isPicked(d, 'Default'), isPicked(d, 'Ocean')]).toEqual(['false', 'true'])
    expect(d.confirm()).toHaveProperty(['options', 'colorScheme'], CHART_PALETTES[1]!.colors)
  })

  it.each(['Default', 'Reset'])('go back to the default with %s', async (name) => {
    const d = await openColours()
    await d.press('Ocean')
    await d.press(name)
    expect(d.confirm().options).not.toHaveProperty('colorScheme', expect.anything())
  })

  it('are picked with the Sheets ColorPicker and land in the chart colours', async () => {
    const d = await openColours()
    expect(d.root.querySelector('input[type="color"]')).toBeNull()
    await vi.waitFor(() => expect(picker(d).dataset.value).toMatch(/^#[0-9a-f]{6}$/i))
    expect(picker(d).dataset.picker).toBe('Score colour')
    picker(d).click()
    await d.settle()
    expect(d.confirm()).toHaveProperty(['options', 'colorScheme', 0], '#123456')
  })
})
