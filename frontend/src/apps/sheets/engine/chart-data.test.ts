import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components'
import { init, use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildOption } from './chart-data.js'

const cfg = (over = {}) => ({
  chartType: 'bar',
  title: '',
  hasHeader: true,
  encoding: { x: 0, y: [1] },
  options: {},
  ...over,
})

describe('buildOption — aggregation', () => {
  const REPEATED = [
    ['Fruit', 'Qty'],
    ['Apple', 10],
    ['Apple', 20],
    ['Banana', 5],
    ['Banana', 15],
  ]
  const agg = (over) =>
    buildOption(cfg({ chartType: 'bar', encoding: { x: 0, y: [1] }, ...over }), REPEATED)

  it('leaves rows untouched when aggregate is absent (default)', () => {
    const opt = agg({})
    expect(opt.xAxis.data).toEqual(['Apple', 'Apple', 'Banana', 'Banana'])
    expect(opt.series[0].data).toEqual([10, 20, 5, 15])
  })

  it('leaves rows untouched when aggregate is "none"', () => {
    const opt = agg({ options: { aggregate: 'none' } })
    expect(opt.series[0].data).toEqual([10, 20, 5, 15])
  })

  it('collapses repeated X values with sum, preserving first-appearance order', () => {
    const opt = agg({ options: { aggregate: 'sum' } })
    expect(opt.xAxis.data).toEqual(['Apple', 'Banana'])
    expect(opt.series[0].data).toEqual([30, 20])
  })

  it('supports avg / min / max / count', () => {
    expect(agg({ options: { aggregate: 'avg' } }).series[0].data).toEqual([15, 10])
    expect(agg({ options: { aggregate: 'min' } }).series[0].data).toEqual([10, 5])
    expect(agg({ options: { aggregate: 'max' } }).series[0].data).toEqual([20, 15])
    expect(agg({ options: { aggregate: 'count' } }).series[0].data).toEqual([2, 2])
  })
})

describe('buildOption — formatted numbers', () => {
  it('plots and sums numbers shown as $1.50, 1,000 or 50%', () => {
    const rows = [
      ['Fruit', 'Price'],
      ['Apple', '$1.50'],
      ['Apple', '1,000'],
      ['Banana', '50%'],
    ]
    const opt = buildOption(cfg({ options: { aggregate: 'sum' } }), rows)
    expect(opt.series[0].data).toEqual([1001.5, 0.5])
    expect(buildOption(cfg(), rows).series[0].data).toEqual([1.5, 1000, 0.5])
  })
})

describe('buildOption — scatter', () => {
  const scatter = (rows, over = {}) => buildOption(cfg({ chartType: 'scatter', ...over }), rows)

  it('plots each row at (x, y)', () => {
    const rows = [
      ['Price', 'Units'],
      [10, 5],
      [20, 3],
      ['$30.00', '1,000'],
    ]
    expect(scatter(rows).series[0].data).toEqual([
      [10, 5],
      [20, 3],
      [30, 1000],
    ])
  })

  it('plots every Y series against the same X column', () => {
    const rows = [
      ['Units', 'Price', 'Cost'],
      [5, 10, 7],
      [3, 20, 9],
    ]
    const opt = scatter(rows, { encoding: { x: 1, y: [0, 2] } })
    expect(opt.series.map((s) => s.data)).toEqual([
      [
        [10, 5],
        [20, 3],
      ],
      [
        [10, 7],
        [20, 9],
      ],
    ])
  })

  it('skips rows whose X or Y is empty or not a number', () => {
    const rows = [
      ['Price', 'Units'],
      [10, 5],
      ['', 4],
      [12, ''],
      ['n/a', 6],
      [14, 'none'],
      [null, 2],
      [16, 8],
    ]
    expect(scatter(rows).series[0].data).toEqual([
      [10, 5],
      [16, 8],
    ])
  })

  it('plots dates in the X column by their day serial', () => {
    const rows = [
      ['Day', 'Units'],
      ['12/11/2025', 3],
      ['12/9/2025', 5],
      ['1/2/2026', 4],
    ]
    const fmts = [['general', 'general'], ...rows.slice(1).map(() => ['m/d/yyyy', 'general'])]
    const opt = buildOption(cfg({ chartType: 'scatter' }), rows, undefined, fmts)
    expect(opt.series[0].data).toEqual([
      [46002, 3],
      [46000, 5],
      [46024, 4],
    ])
    expect(opt.xAxis.scale).toBe(true)
    expect(opt.xAxis.axisLabel.formatter(46000)).toBe('12/9/2025')
    expect(opt.xAxis.axisLabel.formatter(46024)).toBe('1/2/2026')
  })

  it('reads each date in its own day order', () => {
    const rows = [
      ['Day', 'Units'],
      ['09/12/2025', 5],
    ]
    const fmts = [
      ['general', 'general'],
      ['dd/mm/yyyy', 'general'],
    ]
    const opt = buildOption(cfg({ chartType: 'scatter' }), rows, undefined, fmts)
    expect(opt.series[0].data).toEqual([[46000, 5]])
    expect(opt.xAxis.axisLabel.formatter(46000)).toBe('09/12/2025')
  })

  it('skips rows whose X is blank or text and plots the dated rest', () => {
    const rows = [
      ['Day', 'Units'],
      ['12/9/2025', 5],
      ['', 4],
      ['soon', 6],
      ['12/10/2025', 7],
    ]
    const fmts = [
      ['general', 'general'],
      ['m/d/yyyy', 'general'],
      ['general', 'general'],
      ['general', 'general'],
      ['m/d/yyyy', 'general'],
    ]
    const opt = buildOption(cfg({ chartType: 'scatter' }), rows, undefined, fmts)
    expect(opt.series[0].data).toEqual([
      [46000, 5],
      [46001, 7],
    ])
  })

  it('says No data when no row can plot', () => {
    const rows = [
      ['Name', 'Units'],
      ['Ann', 5],
      ['Bob', 3],
    ]
    const opt = scatter(rows)
    expect(opt.title.text).toBe('No data')
    expect(opt.series).toBeUndefined()
  })

  it('keeps a number X axis as before', () => {
    const opt = scatter([
      ['Price', 'Units'],
      [10, 5],
    ])
    expect(opt.xAxis.scale).toBeUndefined()
    expect(opt.xAxis.axisLabel.formatter).toBeUndefined()
    expect(opt.tooltip.formatter).toBeUndefined()
  })

  it('plots dates typed with a month name and shows them as typed', () => {
    const rows = [
      ['Day', 'Units'],
      ['11 Dec 2025', 3],
      ['9 Dec 2025', 5],
      ['2 Jan 2026', 4],
    ]
    const fmts = rows.map(() => ['general', 'general'])
    const opt = buildOption(cfg({ chartType: 'scatter' }), rows, undefined, fmts)
    expect(opt.series[0].data).toEqual([
      [46002, 3],
      [46000, 5],
      [46024, 4],
    ])
    expect(opt.xAxis.scale).toBe(true)
    expect(opt.xAxis.axisLabel.formatter(46000)).toBe('9 Dec 2025')
  })

  it('reads month-first and dashed month names too', () => {
    const fmts = [
      ['general', 'general'],
      ['general', 'general'],
    ]
    const monthFirst = buildOption(
      cfg({ chartType: 'scatter' }),
      [
        ['Day', 'Units'],
        ['Dec 9, 2025', 5],
      ],
      undefined,
      fmts,
    )
    expect(monthFirst.series[0].data).toEqual([[46000, 5]])
    expect(monthFirst.xAxis.axisLabel.formatter(46000)).toBe('Dec 9, 2025')
    const dashed = buildOption(
      cfg({ chartType: 'scatter' }),
      [
        ['Day', 'Units'],
        ['9-December-2025', 5],
      ],
      undefined,
      fmts,
    )
    expect(dashed.series[0].data).toEqual([[46000, 5]])
  })

  it('shows the date, not its day serial, in the tooltip', () => {
    const rows = [
      ['Day', 'Units <b>'],
      ['9 Dec 2025', 5],
    ]
    const fmts = rows.map(() => ['general', 'general'])
    const opt = buildOption(cfg({ chartType: 'scatter' }), rows, undefined, fmts)
    const shown = opt.tooltip.formatter([
      { marker: '•', seriesName: 'Units <b>', value: [46000, 1500], axisValue: 46000 },
    ])
    expect(shown).toContain('9 Dec 2025')
    expect(shown).toContain('1,500')
    expect(shown).toContain('Units &lt;b&gt;')
    expect(shown).not.toContain('46')
  })

  it('leaves bar, line and area series as plain Y values', () => {
    const rows = [
      ['Month', 'Sales'],
      ['Jan', 10],
      ['Feb', ''],
    ]
    for (const chartType of ['bar', 'line', 'area']) {
      expect(buildOption(cfg({ chartType }), rows).series[0].data).toEqual([10, 0])
    }
  })
})

describe('buildOption — rendering', () => {
  it('renders every chart kind without an ECharts console notice', () => {
    use([BarChart, LineChart, PieChart, ScatterChart, GridComponent, LegendComponent])
    use([TitleComponent, TooltipComponent, SVGRenderer])

    const rows = [
      ['Month', 'Sales'],
      ['Jan', 10],
      ['Feb', 20],
    ]
    const notices = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const chartType of ['bar', 'line', 'area', 'scatter', 'pie']) {
      const chart = init(null, null, { renderer: 'svg', ssr: true, width: 480, height: 320 })
      chart.setOption(buildOption(cfg({ chartType }), rows))
      chart.dispose()
    }
    expect(notices.mock.calls).toEqual([])
    expect(warnings.mock.calls).toEqual([])
    notices.mockRestore()
    warnings.mockRestore()
  })
})

describe('buildOption — theme colours', () => {
  const NAMES = [
    '--ink-gray-9',
    '--ink-gray-6',
    '--ink-gray-4',
    '--outline-gray-3',
    '--outline-gray-1',
    '--outline-gray-2',
    '--surface-base',
    '--surface-elevation-2',
  ]
  const tok = (name: string, theme: number) => `rgb(${NAMES.indexOf(name) + 1}, ${theme}, 0)`
  const useTheme = (theme: number) => {
    for (const name of NAMES) document.documentElement.style.setProperty(name, tok(name, theme))
  }
  const rows = [
    ['Month', 'Sales'],
    ['Jan', 10],
    ['Feb', 20],
  ]
  afterEach(() => document.documentElement.removeAttribute('style'))

  it('takes text, axis, grid, legend and tooltip colours from frappe-ui tokens', () => {
    useTheme(0)
    const bar = buildOption(cfg({ title: 'Sales', options: { dataLabels: true } }), rows)
    expect(bar.title.textStyle.color).toBe(tok('--ink-gray-9', 0))
    expect(bar.series[0].label.color).toBe(tok('--ink-gray-9', 0))
    expect(bar.series[0].label.textBorderColor).toBe(tok('--surface-base', 0))
    expect(bar.xAxis.axisLabel.color).toBe(tok('--ink-gray-6', 0))
    expect(bar.yAxis.axisLabel.color).toBe(tok('--ink-gray-6', 0))
    expect(bar.legend.textStyle.color).toBe(tok('--ink-gray-6', 0))
    expect(bar.legend.pageIconColor).toBe(tok('--ink-gray-6', 0))
    expect(bar.xAxis.axisLine.lineStyle.color).toBe(tok('--outline-gray-3', 0))
    expect(bar.yAxis.splitLine.lineStyle.color).toBe(tok('--outline-gray-1', 0))
    expect(bar.tooltip).toMatchObject({
      backgroundColor: tok('--surface-elevation-2', 0),
      borderColor: tok('--outline-gray-2', 0),
      textStyle: { color: tok('--ink-gray-9', 0) },
    })

    const pie = buildOption(cfg({ chartType: 'pie' }), rows)
    expect(pie.series[0].itemStyle.borderColor).toBe(tok('--surface-base', 0))
    expect(pie.series[0].labelLine.lineStyle.color).toBe(tok('--ink-gray-4', 0))
    expect(pie.series[0].label.color).toBe(tok('--ink-gray-9', 0))

    expect(buildOption(cfg(), []).title.textStyle.color).toBe(tok('--ink-gray-4', 0))
  })

  it('reads the tokens on every build, so a theme switch reaches the chart', () => {
    useTheme(0)
    expect(buildOption(cfg({ title: 'Sales' }), rows).title.textStyle.color).toBe(
      tok('--ink-gray-9', 0),
    )
    useTheme(1)
    expect(buildOption(cfg({ title: 'Sales' }), rows).title.textStyle.color).toBe(
      tok('--ink-gray-9', 1),
    )
  })
})
