import { namedDate } from '../core/date-order.js'
import { dateSerialFromShown, dateShownFromSerial, displayNumber } from '../utils/format-number.js'
import type { ChartEncoding, ChartSpec } from './charts.js'

type Row = unknown[]
type Codes = (string | null | undefined)[][]
type DataRow = Record<string, string | number>

interface CommonProps {
  data: DataRow[]
  title?: string | undefined
  palette: string | string[]
  showDataLabels: boolean
}

interface AxisOptions {
  type?: 'category'
  min?: number
  format?: (value: number) => string
  echartOptions?: Record<string, unknown>
}

export interface AxisProps extends CommonProps {
  x: string
  y: string[]
  seriesConfig: Record<string, { label: string }>
  xAxis: AxisOptions
  yAxis?: AxisOptions
  stacked: boolean
  smooth: boolean
}

export interface ScatterProps extends CommonProps {
  x: string
  y: string
  splitBy: string
  label?: string
  xAxis?: AxisOptions
  yAxis?: AxisOptions
}

export interface DonutProps extends CommonProps {
  category: string
  value: string
  order: 'rows'
  maxSlices: number
  centerLabel: string
}

export type BuiltChart =
  | { kind: 'bar' | 'line' | 'area'; props: AxisProps }
  | { kind: 'scatter'; props: ScatterProps }
  | { kind: 'donut'; props: DonutProps }

export type ChartKind = BuiltChart['kind']

const X = 'x'
const Y = 'y'
const SERIES = 'series'
const LABEL = 'label'
const CATEGORY = 'category'
const VALUE = 'value'

const MAX_CATEGORY_ROWS = 500
const MAX_LABELLED_POINTS = 1000

/**
 * The frappe-ui chart and the props it draws a saved Sheets chart with.
 * @param config — ChartConfig from createChartEngine
 * @param matrix — 2D source values from getRangeValues
 * @param numFmts — the cells' number format codes, same shape as `matrix`
 */
export function chartProps(
  config: ChartSpec,
  matrix: Row[] | null | undefined,
  numFmts?: Codes | null,
): BuiltChart {
  const hasHeader = config.hasHeader !== false
  const { headerRow, dataRows: shownRows } = _splitHeader(matrix ?? [], hasHeader)
  const encoding = _normaliseEncoding(config.encoding, matrix?.[0]?.length || 0)
  const scatterX =
    config.chartType === 'scatter'
      ? _datesToSerials(
          shownRows,
          encoding.x,
          numFmts ? _splitHeader(numFmts, hasHeader).dataRows : null,
        )
      : null
  const dataRows = scatterX?.rows ?? shownRows
  const rows = _aggregate(dataRows, encoding, config.options?.aggregate)

  switch (config.chartType) {
    case 'pie':
      return _donut(config, headerRow, rows, encoding)
    case 'scatter':
      return _scatter(config, headerRow, rows, encoding, scatterX?.dateCode)
    case 'line':
    case 'area':
      return _axis(config, headerRow, rows, encoding, config.chartType)
    default:
      return _axis(config, headerRow, rows, encoding, 'bar')
  }
}

function _common(config: ChartSpec): Pick<CommonProps, 'title' | 'palette'> {
  const scheme = config.options?.colorScheme
  return {
    title: config.title?.trim() || undefined,
    palette: scheme?.length ? scheme : 'categorical',
  }
}

function _hiddenGrid() {
  return { echartOptions: { splitLine: { show: false } } }
}

function _seriesNames(headerRow: Row | null, cols: number[]) {
  const counts = new Map<string, number>()
  return cols.map((colIdx, i) => {
    const name = _toLabel(headerRow?.[colIdx]) || `Series ${i + 1}`
    const seen = counts.get(name) || 0
    counts.set(name, seen + 1)
    return seen === 0 ? name : `${name} (${seen + 1})`
  })
}

function _axis(
  config: ChartSpec,
  headerRow: Row | null,
  dataRows: Row[],
  encoding: ChartEncoding,
  kind: 'bar' | 'line' | 'area',
): BuiltChart {
  const names = _seriesNames(headerRow, encoding.y)
  const series = encoding.y.map((col, i) => ({ col, key: `s${i}`, label: names[i] ?? '' }))
  const keys = series.map((s) => s.key)
  const stacked = !!config.options?.stacked
  const measures = series.map((s) => (r: Row) => _toNum(r[s.col]))
  if (stacked) measures.push((r) => series.reduce((sum, s) => sum + _toNum(r[s.col]), 0))
  const data = _thin(dataRows, measures).map((r): DataRow =>
    Object.fromEntries([
      [X, _toLabel(r[encoding.x])],
      ...series.map((s) => [s.key, _toNum(r[s.col])]),
    ]),
  )
  return {
    kind,
    props: {
      ..._common(config),
      data,
      x: X,
      y: keys,
      seriesConfig: Object.fromEntries(series.map((s) => [s.key, { label: s.label }])),
      xAxis: { type: 'category' },
      ...(config.options?.gridLines === false && { yAxis: _hiddenGrid() }),
      stacked,
      smooth: !!config.options?.smooth,
      showDataLabels:
        !!config.options?.dataLabels && data.length * keys.length <= MAX_LABELLED_POINTS,
    },
  }
}

function _scatter(
  config: ChartSpec,
  headerRow: Row | null,
  dataRows: Row[],
  encoding: ChartEncoding,
  dateCode?: string,
): BuiltChart {
  const names = _seriesNames(headerRow, encoding.y)
  const noGrid = config.options?.gridLines === false
  const points: { x: number; y: number; series: string }[] = []
  encoding.y.forEach((colIdx, i) => {
    for (const r of dataRows) {
      const x = displayNumber(r[encoding.x])
      const y = displayNumber(r[colIdx])
      if (!isNaN(x) && !isNaN(y)) points.push({ x, y, series: names[i] ?? '' })
    }
  })
  const labels = !!config.options?.dataLabels && points.length <= MAX_LABELLED_POINTS
  const fromZero = points.every((p) => p.y >= 0)
  const data = points.map((p) => ({
    [X]: p.x,
    [Y]: p.y,
    [SERIES]: p.series,
    ...(labels && { [LABEL]: p.y.toLocaleString('en') }),
  }))
  return {
    kind: 'scatter',
    props: {
      ..._common(config),
      data,
      x: X,
      y: Y,
      splitBy: SERIES,
      ...(labels && { label: LABEL }),
      showDataLabels: labels,
      ...((dateCode || noGrid) && {
        xAxis: {
          ...(dateCode && { format: (v: number) => dateShownFromSerial(v, dateCode) }),
          ...(noGrid && _hiddenGrid()),
        },
      }),
      ...((fromZero || noGrid) && {
        yAxis: { ...(fromZero && { min: 0 }), ...(noGrid && _hiddenGrid()) },
      }),
    },
  }
}

function _donut(
  config: ChartSpec,
  headerRow: Row | null,
  dataRows: Row[],
  encoding: ChartEncoding,
): BuiltChart {
  const valueCol = encoding.y[0]
  const data = dataRows.flatMap((r) => {
    const value = _toNum(valueCol === undefined ? undefined : r[valueCol])
    return value !== 0 ? [{ [CATEGORY]: _toLabel(r[encoding.x]), [VALUE]: value }] : []
  })
  return {
    kind: 'donut',
    props: {
      ..._common(config),
      data,
      category: CATEGORY,
      value: VALUE,
      order: 'rows',
      maxSlices: Math.max(1, data.length),
      centerLabel: (valueCol !== undefined && _toLabel(headerRow?.[valueCol])) || 'Value',
      showDataLabels: config.options?.dataLabels !== false,
    },
  }
}

function _thin(rows: Row[], measures: ((r: Row) => number)[]): Row[] {
  if (rows.length <= MAX_CATEGORY_ROWS) return rows
  const perBucket = 2 * Math.max(1, measures.length)
  const buckets = Math.max(1, Math.floor((MAX_CATEGORY_ROWS - 2) / perBucket))
  const keep = new Set([0, rows.length - 1])
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor((b * rows.length) / buckets)
    const to = Math.floor(((b + 1) * rows.length) / buckets)
    for (const measure of measures) {
      let lo = from
      let hi = from
      let min = Infinity
      let max = -Infinity
      for (let i = from; i < to; i++) {
        const row = rows[i]
        if (!row) continue
        const v = measure(row)
        if (v < min) [min, lo] = [v, i]
        if (v > max) [max, hi] = [v, i]
      }
      keep.add(lo).add(hi)
    }
  }
  return [...keep]
    .sort((a, b) => a - b)
    .flatMap((i) => {
      const row = rows[i]
      return row ? [row] : []
    })
}

function _aggregate(dataRows: Row[], encoding: ChartEncoding, aggFn: string | undefined): Row[] {
  if (!aggFn || aggFn === 'none') return dataRows
  const groups = new Map<string, { keyVal: unknown; rows: Row[] }>()
  for (const r of dataRows) {
    const keyVal = r[encoding.x]
    const key = _toLabel(keyVal)
    let g = groups.get(key)
    if (!g) {
      g = { keyVal, rows: [] }
      groups.set(key, g)
    }
    g.rows.push(r)
  }
  const width = Math.max(encoding.x, ...encoding.y, 0) + 1
  const out: Row[] = []
  for (const g of groups.values()) {
    const row: Row = new Array(width).fill('')
    row[encoding.x] = g.keyVal
    for (const col of encoding.y) row[col] = _applyAgg(aggFn, g.rows, col)
    out.push(row)
  }
  return out
}

function _applyAgg(fn: string, rows: Row[], col: number) {
  const nums: number[] = []
  let nonEmpty = 0
  for (const r of rows) {
    const v = r[col]
    if (v === '' || v == null) continue
    nonEmpty++
    const n = displayNumber(v)
    if (!isNaN(n)) nums.push(n)
  }
  switch (fn) {
    case 'count':
      return nonEmpty
    case 'avg':
      return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0
    case 'min':
      return nums.length ? nums.reduce((a, b) => (b < a ? b : a)) : 0
    case 'max':
      return nums.length ? nums.reduce((a, b) => (b > a ? b : a)) : 0
    case 'sum':
    default:
      return nums.reduce((a, b) => a + b, 0)
  }
}

interface SplitHeader<Row> {
  headerRow: Row | null
  dataRows: Row[]
}

function _splitHeader<T extends unknown[]>(matrix: T[], hasHeader: boolean): SplitHeader<T> {
  if (hasHeader && matrix.length > 1) {
    return { headerRow: matrix[0]!, dataRows: matrix.slice(1) }
  }
  return { headerRow: null, dataRows: matrix }
}

function _normaliseEncoding(enc: ChartEncoding | undefined, ncols: number): ChartEncoding {
  const x = enc && Number.isInteger(enc.x) ? enc.x : 0
  let y = enc?.y
  if (!Array.isArray(y) || !y.length) {
    y = []
    for (let i = 0; i < ncols; i++) if (i !== x) y.push(i)
  }
  return { x, y }
}

function _toNum(v: unknown) {
  if (v === '' || v == null) return 0
  const n = displayNumber(v)
  return isNaN(n) ? 0 : n
}

interface DatesToSerialsResult {
  rows: Row[]
  dateCode?: string | undefined
}

function _datesToSerials(dataRows: Row[], xCol: number, codes: Codes | null): DatesToSerialsResult {
  let dateCode: string | undefined
  const rows = dataRows.map((r, i) => {
    const code = codes?.[i]?.[xCol]
    if (!isNaN(displayNumber(r[xCol]))) return r
    const shown = dateSerialFromShown(r[xCol], code)
    const date = isNaN(shown) ? namedDate(String(r[xCol] ?? '')) : { serial: shown, code }
    if (!date) return r
    dateCode ??= date.code ?? undefined
    const out = r.slice()
    out[xCol] = date.serial
    return out
  })
  return { rows, dateCode }
}

function _toLabel(v: unknown) {
  if (v == null) return ''
  return typeof v === 'string' ? v : String(v)
}
