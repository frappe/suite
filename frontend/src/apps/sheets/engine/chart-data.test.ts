import { describe, expect, it } from 'vitest'

import { chartProps, type AxisProps } from './chart-data.js'
import type { ChartSpec } from './charts.js'

type Matrix = Parameters<typeof chartProps>[1]
type Fmts = Parameters<typeof chartProps>[2]

const cfg = (over: ChartSpec = {}): ChartSpec => ({
  chartType: 'bar',
  title: '',
  hasHeader: true,
  encoding: { x: 0, y: [1] },
  options: {},
  ...over,
})

const built = (config: ChartSpec, matrix: Matrix, fmts?: Fmts) => chartProps(config, matrix, fmts)
function axis(config: ChartSpec, matrix: Matrix) {
  const b = built(config, matrix)
  if (b.kind === 'scatter' || b.kind === 'donut') throw new Error(`drew a ${b.kind}`)
  return b.props
}
function donut(config: ChartSpec, matrix: Matrix) {
  const b = built({ ...config, chartType: 'pie' }, matrix)
  if (b.kind !== 'donut') throw new Error(`drew a ${b.kind}`)
  return b.props
}
function scatterOf(config: ChartSpec, matrix: Matrix, fmts?: Fmts) {
  const b = built({ ...config, chartType: 'scatter' }, matrix, fmts)
  if (b.kind !== 'scatter') throw new Error(`drew a ${b.kind}`)
  return b.props
}
const column = (p: AxisProps, key: string | undefined) => p.data.map((r) => r[key!])

describe('chartProps — aggregation', () => {
  const REPEATED = [
    ['Fruit', 'Qty'],
    ['Apple', 10],
    ['Apple', 20],
    ['Banana', 5],
    ['Banana', 15],
  ]
  const agg = (over: ChartSpec) =>
    axis(cfg({ chartType: 'bar', encoding: { x: 0, y: [1] }, ...over }), REPEATED)
  const ys = (p: AxisProps) => column(p, p.y[0])

  it('leaves rows untouched when aggregate is absent (default)', () => {
    const p = agg({})
    expect(column(p, p.x)).toEqual(['Apple', 'Apple', 'Banana', 'Banana'])
    expect(ys(p)).toEqual([10, 20, 5, 15])
  })

  it('leaves rows untouched when aggregate is "none"', () => {
    expect(ys(agg({ options: { aggregate: 'none' } }))).toEqual([10, 20, 5, 15])
  })

  it('collapses repeated X values with sum, preserving first-appearance order', () => {
    const p = agg({ options: { aggregate: 'sum' } })
    expect(column(p, p.x)).toEqual(['Apple', 'Banana'])
    expect(ys(p)).toEqual([30, 20])
  })

  it('supports avg / min / max / count', () => {
    expect(ys(agg({ options: { aggregate: 'avg' } }))).toEqual([15, 10])
    expect(ys(agg({ options: { aggregate: 'min' } }))).toEqual([10, 5])
    expect(ys(agg({ options: { aggregate: 'max' } }))).toEqual([20, 15])
    expect(ys(agg({ options: { aggregate: 'count' } }))).toEqual([2, 2])
  })
})

describe('chartProps — bar, line and area rows', () => {
  const ROWS = [
    ['Month', 'Sales', 'Cost', 'Sales'],
    ['Jan', 10, 4, 1],
    ['Feb', '', 6, 2],
  ]

  it('draws each kind with its own frappe-ui chart', () => {
    for (const chartType of ['bar', 'line', 'area']) {
      expect(built(cfg({ chartType }), ROWS).kind).toBe(chartType)
    }
    expect(built(cfg({ chartType: 'something-old' }), ROWS).kind).toBe('bar')
  })

  it('turns the matrix into one row per X with a number per series', () => {
    const p = axis(cfg({ encoding: { x: 0, y: [1, 2] } }), ROWS)
    expect(p.data).toEqual([
      { [p.x]: 'Jan', [p.y[0]!]: 10, [p.y[1]!]: 4 },
      { [p.x]: 'Feb', [p.y[0]!]: 0, [p.y[1]!]: 6 },
    ])
    expect(p.xAxis.type).toBe('category')
  })

  it('names each series by its header, keeping repeated headers apart', () => {
    const p = axis(cfg({ encoding: { x: 0, y: [1, 2, 3] } }), ROWS)
    expect(p.y.map((k) => p.seriesConfig[k]?.label)).toEqual(['Sales', 'Cost', 'Sales (2)'])
  })

  it('names headerless series by their place', () => {
    const p = axis(cfg({ hasHeader: false, encoding: { x: 0, y: [2] } }), ROWS.slice(1))
    expect(p.seriesConfig[p.y[0]!]?.label).toBe('Series 1')
  })

  it('plots numbers shown as $1.50, 1,000 or 50%', () => {
    const rows = [
      ['Fruit', 'Price'],
      ['Apple', '$1.50'],
      ['Apple', '1,000'],
      ['Banana', '50%'],
    ]
    const p = axis(cfg(), rows)
    expect(column(p, p.y[0])).toEqual([1.5, 1000, 0.5])
    const summed = axis(cfg({ options: { aggregate: 'sum' } }), rows)
    expect(column(summed, summed.y[0])).toEqual([1001.5, 0.5])
  })

  it('keeps dates on the X axis as the cells show them, one slot each', () => {
    const rows = [
      ['Day', 'Units'],
      ['2025-12-09', 5],
      ['12/10/2025', 7],
    ]
    const p = axis(cfg({ chartType: 'line' }), rows)
    expect(column(p, p.x)).toEqual(['2025-12-09', '12/10/2025'])
    expect(p.xAxis.type).toBe('category')
  })

  it('passes the saved options through', () => {
    const p = axis(
      cfg({
        chartType: 'area',
        title: '  Sales  ',
        options: { stacked: true, smooth: true, dataLabels: true },
      }),
      ROWS,
    )
    expect(p).toMatchObject({
      title: 'Sales',
      stacked: true,
      smooth: true,
      showDataLabels: true,
    })
    const plain = axis(cfg({ title: '  ' }), ROWS)
    expect(plain.title).toBeUndefined()
    expect(plain.stacked).toBe(false)
    expect(plain.showDataLabels).toBe(false)
  })

  it('hides the grid lines only when the chart turned them off', () => {
    expect(axis(cfg(), ROWS).yAxis).toBeUndefined()
    const off = axis(cfg({ options: { gridLines: false } }), ROWS)
    expect(off.yAxis).toEqual({ echartOptions: { splitLine: { show: false } } })
  })

  const LONG = [
    ['N', 'Wave', 'Step'],
    ...Array.from({ length: 5000 }, (_, i) => [
      String(i + 1),
      i === 2717 ? 9999 : i === 4001 ? -9999 : Math.round(100 * Math.sin(i / 40)),
      i < 2500 ? 1 : 2,
    ]),
  ]

  it('draws at most 500 rows of a long line, bar or area chart', () => {
    for (const chartType of ['line', 'bar', 'area']) {
      const p = axis(cfg({ chartType, encoding: { x: 0, y: [1, 2] } }), LONG)
      expect(p.data.length).toBeLessThanOrEqual(500)
      expect(p.data.length).toBeGreaterThan(100)
    }
  })

  it("keeps a long chart's first and last rows, every peak and dip, in sheet order", () => {
    const p = axis(cfg({ chartType: 'line', encoding: { x: 0, y: [1, 2] } }), LONG)
    const xs = column(p, p.x).map(Number)
    expect(xs[0]).toBe(1)
    expect(xs.at(-1)).toBe(5000)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    expect(column(p, p.y[0])).toContain(9999)
    expect(column(p, p.y[0])).toContain(-9999)
    expect(new Set(column(p, p.y[1]))).toEqual(new Set([1, 2]))
  })

  it('leaves a chart of 500 rows or fewer whole', () => {
    const rows = LONG.slice(0, 501)
    expect(axis(cfg({ chartType: 'bar' }), rows).data).toHaveLength(500)
  })

  it("keeps a long stacked chart's tallest stack", () => {
    const rows = [
      ['N', 'A', 'B'],
      ...Array.from({ length: 5000 }, (_, i) => [
        String(i + 1),
        i === 1000 ? 50 : i === 1001 ? 40 : i === 1003 ? 10 : 10,
        i === 1003 ? 50 : i === 1001 ? 40 : i === 1000 ? 10 : 10,
      ]),
    ]
    const p = axis(
      cfg({ chartType: 'bar', encoding: { x: 0, y: [1, 2] }, options: { stacked: true } }),
      rows,
    )
    expect(column(p, p.x)).toContain('1002')
  })

  it('draws data labels only while a chart has at most 1,000 labelled points', () => {
    const rows = LONG.slice(0, 401)
    const two = axis(
      cfg({ chartType: 'line', encoding: { x: 0, y: [1, 2] }, options: { dataLabels: true } }),
      rows,
    )
    expect(two.showDataLabels).toBe(true)
    const three = axis(
      cfg({ chartType: 'line', encoding: { x: 0, y: [1, 2, 1] }, options: { dataLabels: true } }),
      rows,
    )
    expect(three.showDataLabels).toBe(false)
    const cloud = scatterOf(
      cfg({ options: { dataLabels: true } }),
      LONG.map((r) => [r[0], r[1]]),
    )
    expect(cloud.showDataLabels).toBe(false)
    expect(cloud.label).toBeUndefined()
    expect(cloud.data[0]).not.toHaveProperty('label')
  })

  it('plots every point of a long scatter', () => {
    const rows = LONG.map((r) => [r[0], r[1]])
    expect(scatterOf(cfg(), rows).data).toHaveLength(5000)
  })
})

describe('chartProps — colours', () => {
  const ROWS = [
    ['Week', 'Sales'],
    [1, 10],
  ]

  it("uses frappe-ui's categorical colours when no scheme was picked", () => {
    for (const chartType of ['bar', 'line', 'area', 'scatter', 'pie']) {
      expect(built(cfg({ chartType }), ROWS).props.palette).toBe('categorical')
      expect(built(cfg({ chartType, options: { colorScheme: [] } }), ROWS).props.palette).toBe(
        'categorical',
      )
    }
  })

  it('keeps a picked scheme', () => {
    const colorScheme = ['#123456', '#abcdef']
    for (const chartType of ['bar', 'line', 'area', 'scatter', 'pie']) {
      expect(built(cfg({ chartType, options: { colorScheme } }), ROWS).props.palette).toEqual(
        colorScheme,
      )
    }
  })
})

describe('chartProps — pie', () => {
  const ROWS = [
    ['Fruit', 'Qty'],
    ['Apple', 10],
    ['Pear', 0],
    ['Banana', '5'],
  ]

  it('draws a ring of every non-zero row, in row order', () => {
    const p = donut(cfg(), ROWS)
    expect(p.data).toEqual([
      { [p.category]: 'Apple', [p.value]: 10 },
      { [p.category]: 'Banana', [p.value]: 5 },
    ])
    expect(p.order).toBe('rows')
    expect(p.maxSlices).toBeGreaterThanOrEqual(2)
    expect(p.centerLabel).toBe('Qty')
  })

  it('never folds rows into "Others"', () => {
    const rows = [['Name', 'N'], ...Array.from({ length: 20 }, (_, i) => [`R${i}`, i + 1])]
    expect(donut(cfg(), rows).maxSlices).toBeGreaterThanOrEqual(20)
  })

  it('shows slice labels unless the chart turned them off', () => {
    expect(donut(cfg(), ROWS).showDataLabels).toBe(true)
    expect(donut(cfg({ options: { dataLabels: false } }), ROWS).showDataLabels).toBe(false)
  })

  it('hands frappe-ui no slices when every slice is zero, so it shows its empty state', () => {
    const p = donut(cfg({ title: 'Kept' }), [
      ['A', 'B'],
      ['x', 0],
    ])
    expect(p.data).toEqual([])
    expect(p.title).toBe('Kept')
  })
})

describe('chartProps — scatter', () => {
  const scatter = (rows: Matrix, over: ChartSpec = {}, fmts?: Fmts) =>
    scatterOf(cfg(over), rows, fmts)
  const points = (p: ReturnType<typeof scatterOf>) => p.data.map((r) => [r[p.x], r[p.y]])

  it('plots each row at (x, y)', () => {
    const rows = [
      ['Price', 'Units'],
      [10, 5],
      [20, 3],
      ['$30.00', '1,000'],
    ]
    expect(points(scatter(rows))).toEqual([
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
    const p = scatter(rows, { encoding: { x: 1, y: [0, 2] } })
    expect(p.data.map((r) => [r[p.splitBy], r[p.x], r[p.y]])).toEqual([
      ['Units', 10, 5],
      ['Units', 20, 3],
      ['Cost', 10, 7],
      ['Cost', 20, 9],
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
    expect(points(scatter(rows))).toEqual([
      [10, 5],
      [16, 8],
    ])
  })

  it('plots dates in the X column by their day serial and prints them as shown', () => {
    const rows = [
      ['Day', 'Units'],
      ['12/11/2025', 3],
      ['12/9/2025', 5],
      ['1/2/2026', 4],
    ]
    const fmts = [['general', 'general'], ...rows.slice(1).map(() => ['m/d/yyyy', 'general'])]
    const p = scatter(rows, {}, fmts)
    expect(points(p)).toEqual([
      [46002, 3],
      [46000, 5],
      [46024, 4],
    ])
    expect(p.xAxis?.format?.(46000)).toBe('12/9/2025')
    expect(p.xAxis?.format?.(46024)).toBe('1/2/2026')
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
    const p = scatter(rows, {}, fmts)
    expect(points(p)).toEqual([[46000, 5]])
    expect(p.xAxis?.format?.(46000)).toBe('09/12/2025')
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
    expect(points(scatter(rows, {}, fmts))).toEqual([
      [46000, 5],
      [46001, 7],
    ])
  })

  it('plots dates typed with a month name and prints them as typed', () => {
    const rows = [
      ['Day', 'Units'],
      ['11 Dec 2025', 3],
      ['9 Dec 2025', 5],
    ]
    const fmts = rows.map(() => ['general', 'general'])
    const p = scatter(rows, {}, fmts)
    expect(points(p)).toEqual([
      [46002, 3],
      [46000, 5],
    ])
    expect(p.xAxis?.format?.(46000)).toBe('9 Dec 2025')
  })

  it('reads month-first and dashed month names too', () => {
    const fmts = [
      ['general', 'general'],
      ['general', 'general'],
    ]
    const monthFirst = scatter(
      [
        ['Day', 'Units'],
        ['Dec 9, 2025', 5],
      ],
      {},
      fmts,
    )
    expect(points(monthFirst)).toEqual([[46000, 5]])
    expect(monthFirst.xAxis?.format?.(46000)).toBe('Dec 9, 2025')
    const dashed = scatter(
      [
        ['Day', 'Units'],
        ['9-December-2025', 5],
      ],
      {},
      fmts,
    )
    expect(points(dashed)).toEqual([[46000, 5]])
  })

  it('hides both grid directions when the chart turned grid lines off', () => {
    const rows = [
      ['Day', 'Units'],
      ['12/9/2025', 5],
    ]
    const fmts = [
      ['general', 'general'],
      ['m/d/yyyy', 'general'],
    ]
    const off = scatter(rows, { options: { gridLines: false } }, fmts)
    const hidden = { echartOptions: { splitLine: { show: false } } }
    expect(off.xAxis).toMatchObject(hidden)
    expect(off.xAxis?.format?.(46000)).toBe('12/9/2025')
    expect(off.yAxis).toEqual({ ...hidden, min: 0 })
    expect(
      scatter(
        [
          ['P', 'U'],
          [1, 2],
        ],
        { options: { gridLines: false } },
      ).xAxis,
    ).toEqual(hidden)
    expect(scatter(rows, {}, fmts).yAxis).toEqual({ min: 0 })
  })

  it('starts the Y axis at 0 when no value is below it, and follows the data when one is', () => {
    expect(
      scatter([
        ['Price', 'Units'],
        [10, 40],
        [20, 0],
        [30, 90],
      ]).yAxis,
    ).toEqual({ min: 0 })
    expect(
      scatter([
        ['Price', 'Units'],
        [10, 40],
        [20, -5],
      ]).yAxis,
    ).toBeUndefined()
    expect(
      scatter(
        [
          ['Price', 'A', 'B'],
          [10, 40, -1],
        ],
        { encoding: { x: 0, y: [1, 2] } },
      ).yAxis,
    ).toBeUndefined()
  })

  it('keeps a number X axis as numbers', () => {
    const p = scatter([
      ['Price', 'Units'],
      [10, 5],
    ])
    expect(p.xAxis).toBeUndefined()
  })

  it('prints each Y value beside its point when data labels are on', () => {
    const rows = [
      ['Price', 'Units'],
      [10, 1500],
    ]
    const p = scatter(rows, { options: { dataLabels: true } })
    expect(p.showDataLabels).toBe(true)
    expect(p.data[0]?.[p.label!]).toBe('1,500')
    const plain = scatter(rows)
    expect(plain.showDataLabels).toBe(false)
    expect(plain.label).toBeUndefined()
    expect(plain.data[0]).not.toHaveProperty('label')
  })

  it('hands frappe-ui no points when no row can plot', () => {
    expect(
      scatter([
        ['Name', 'Units'],
        ['Ann', 5],
      ]).data,
    ).toEqual([])
  })
})

describe('chartProps — empty', () => {
  it('draws the saved kind with no rows for an empty range, keeping the title', () => {
    for (const matrix of [[], null]) {
      const b = chartProps(cfg({ chartType: 'line', title: 'Sales' }), matrix)
      expect(b.kind).toBe('line')
      expect(b.props.data).toEqual([])
      expect(b.props.title).toBe('Sales')
    }
  })
})
