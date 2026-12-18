import { COL_HEADER_H, ROW_HEADER_W } from '../canvas/constants'
import { sheetPrefix } from '../canvas/input/range-picker'
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../core/view-model'
import {
  CHART_AGGREGATIONS,
  CHART_TYPES,
  chartBox,
  DEFAULT_CHART_SIZE,
  type ChartConfig,
  type ChartEncoding,
  type ChartOptions,
  type ChartPosition,
  type ChartSnapshot,
} from '../engine/charts'
import { newItemId } from '../engine/item-id'
import { parseA1Range } from '../engine/ref-remap'
import { colLabel } from '../utils/cells'
import { MAX_COL, MAX_ROW } from '../utils/legacy-sheet'
import { a1, colNumber, defined, hasOnly, isHex, known, TEXT_MAX, type Fields } from './agentFields'
import { cellArea, heldObject, shownStore, storedShape } from './agentObjects'
import { refuseField } from './agentRefusal'
import type { Group, StepsBuild } from './agentSteps'
import { heldStore } from './editor/glueStores'
import { readSource } from './editor/places'
import { isRecord } from './editor/values'
import type { Axis } from './ids'
import type { Tab } from './lists'
import type { Box } from './objects'
import { fromIds } from './refs'
import type { Edit } from './session/types'
import type { ObjectValue } from './steps'
import type { SharedWorkbook } from './workbook'

const CHART_FIELDS = [
  'type',
  'source',
  'anchor',
  'width',
  'height',
  'title',
  'header',
  'x',
  'y',
  'options',
] as const
const CHART_SIDES: [number, number] = [80, 4000]
const CHART_FLAGS = ['stacked', 'smooth', 'showLegend', 'dataLabels', 'gridLines'] as const
const SCHEME_MAX = 20

function chartSide(value: unknown, field: string): number {
  const [least, most] = CHART_SIDES
  if (typeof value !== 'number' || !Number.isInteger(value) || value < least || value > most)
    refuseField(field)
  return value
}

function chartOptionsOf(given: unknown): ChartOptions {
  const fields = [...CHART_FLAGS, 'aggregate', 'colorScheme']
  if (!isRecord(given) || !hasOnly(given, fields)) refuseField('options')
  const options: ChartOptions = {}
  for (const flag of CHART_FLAGS) {
    const value = given[flag]
    if (value === undefined) continue
    if (typeof value !== 'boolean') refuseField('options')
    options[flag] = value
  }
  const { aggregate, colorScheme } = given
  if (aggregate !== undefined) {
    const known = CHART_AGGREGATIONS.find(({ value }) => value === aggregate)
    options.aggregate = known?.value ?? refuseField('options')
  }
  if (colorScheme !== undefined) {
    const isScheme =
      Array.isArray(colorScheme) && colorScheme.length <= SCHEME_MAX && colorScheme.every(isHex)
    if (!isScheme) refuseField('options')
    options.colorScheme = colorScheme
  }
  return options
}

function sizer(workbook: SharedWorkbook, tab: Tab, axis: Axis) {
  const setting = workbook.objects(tab.id).find(([, type]) => type === 'defaultSize')?.[2]
  const held = setting?.[axis]
  const base = axis === 'row' ? DEFAULT_ROW_H : DEFAULT_COL_W
  const usual = typeof held === 'number' && held > 0 ? held : base
  const line = axis === 'row' ? tab.rows : tab.cols
  const sizes = new Map<number, number>()
  for (const [id, size] of workbook.lineSizes(tab.id, axis)) {
    const at = line.pos(id)
    if (at >= 0) sizes.set(at, size.hidden ? 0 : (size.size ?? usual))
  }
  return { usual, sizes }
}

function edgeOf(workbook: SharedWorkbook, tab: Tab, axis: Axis, pos: number): number {
  const { usual, sizes } = sizer(workbook, tab, axis)
  let edge = pos * usual
  for (const [at, size] of sizes) if (at < pos) edge += size - usual
  return edge
}

function lineAt(workbook: SharedWorkbook, tab: Tab, axis: Axis, pixels: number): number {
  const { usual, sizes } = sizer(workbook, tab, axis)
  const most = (axis === 'row' ? MAX_ROW : MAX_COL) - 1
  let [pos, left] = [0, Math.max(0, pixels)]
  while (pos < most) {
    const size = sizes.get(pos) ?? usual
    if (left < size) break
    left -= size
    pos++
  }
  return pos
}

function anchorOf(build: StepsBuild, step: Fields, group: Group) {
  const { tab, box } = cellArea(build, step, 'anchor', group)
  if (box[0] !== box[2] || box[1] !== box[3]) refuseField('anchor')
  const { workbook } = build
  return {
    tab,
    x: ROW_HEADER_W + edgeOf(workbook, tab, 'col', box[1]),
    y: COL_HEADER_H + edgeOf(workbook, tab, 'row', box[0]),
  }
}

function anchorAt(workbook: SharedWorkbook, tab: Tab, x: number, y: number): string {
  const col = lineAt(workbook, tab, 'col', x - ROW_HEADER_W)
  const row = lineAt(workbook, tab, 'row', y - COL_HEADER_H)
  return sheetPrefix(tab.name) + colLabel(col) + (row + 1)
}

function encodingOf(step: Fields, box: Box, held?: ChartEncoding): ChartEncoding {
  const width = box[3] - box[1] + 1
  const offset = (letters: unknown, field: string) => {
    const at = colNumber(letters, field) - box[1]
    if (at < 0 || at >= width) refuseField(field)
    return at
  }
  const x = step.x === undefined ? (held?.x ?? 0) : offset(step.x, 'x')
  if (step.y === undefined) {
    const kept = held?.y.filter((at) => at !== x && at < width) ?? []
    if (kept.length) return { x, y: kept }
    return { x, y: [...Array(width).keys()].filter((at) => at !== x) }
  }
  const { y } = step
  if (!Array.isArray(y) || !y.length || y.length > width) refuseField('y')
  const series = y.map((letters) => offset(letters, 'y'))
  if (new Set(series).size !== series.length) refuseField('y')
  return { x, y: series }
}

function chartFields(step: Fields, chart: ChartConfig): ChartConfig {
  const next = { ...chart }
  const { type, title, header } = step
  if (type !== undefined) {
    if (typeof type !== 'string' || !CHART_TYPES.some((one) => one === type)) refuseField('type')
    next.chartType = type
  }
  if (title !== undefined) {
    if (typeof title !== 'string' || title.length > TEXT_MAX) refuseField('title')
    next.title = title
  }
  if (header !== undefined) {
    if (typeof header !== 'boolean') refuseField('header')
    next.hasHeader = header
  }
  if (step.options !== undefined)
    next.options = { ...chart.options, ...chartOptionsOf(step.options) }
  return next
}

function chartEdits(build: StepsBuild, tab: Tab, chart: ChartConfig): Edit[] {
  return build.objects({ charts: shownStore({ charts: { [chart.id]: chart } }) }, tab)
}

export function addChart(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', ...CHART_FIELDS])
  if (step.type === undefined) refuseField('type')
  const source = cellArea(build, step, 'source', group)
  const { tab, x, y } = anchorOf(build, step, group)
  const width = step.width === undefined ? DEFAULT_CHART_SIZE.width : chartSide(step.width, 'width')
  const height =
    step.height === undefined ? DEFAULT_CHART_SIZE.height : chartSide(step.height, 'height')
  const chart = chartFields(step, {
    id: `chart_${newItemId()}`,
    sourceSheet: source.tab.name,
    sourceRange: a1(source.box),
    hasHeader: true,
    encoding: encodingOf(step, source.box),
    position: { sheet: tab.name, x, y, width, height },
  })
  return chartEdits(build, tab, chart)
}

export function updateChart(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'id', ...CHART_FIELDS])
  const held = heldObject(build, step, 'chart', group)
  const charts = heldStore<ChartSnapshot>({ charts: {} })
  storedShape(build, held.tab, { charts })
  const chart = chartFields(step, charts.snapshot().charts[held.id] ?? refuseField('id'))
  const position: ChartPosition = { ...chartBox(chart.position), sheet: held.tab.name }
  if (step.anchor !== undefined) {
    const anchor = anchorOf(build, step, group)
    if (anchor.tab !== held.tab) refuseField('anchor')
    Object.assign(position, { x: anchor.x, y: anchor.y })
  }
  if (step.width !== undefined) position.width = chartSide(step.width, 'width')
  if (step.height !== undefined) position.height = chartSide(step.height, 'height')
  let box = sourceBox(chart.sourceRange)
  let encoding = chart.encoding
  if (step.source !== undefined) {
    const source = cellArea(build, step, 'source', group)
    Object.assign(chart, { sourceSheet: source.tab.name, sourceRange: a1(source.box) })
    box = source.box
    encoding = undefined
  }
  if (step.x !== undefined || step.y !== undefined || !encoding) {
    if (!box) refuseField('source')
    encoding = encodingOf(step, box, encoding)
  }
  return chartEdits(build, held.tab, { ...chart, encoding, position })
}

function sourceBox(range: string | undefined): Box | null {
  const rect = parseA1Range(range)
  return rect ? [rect.r0, rect.c0, rect.r1, rect.c1] : null
}

export function chartShown(workbook: SharedWorkbook, tab: Tab, value: ObjectValue): Fields {
  const { formula, encoding, position, sourceSheet, sourceRange } = value
  const text = formula === undefined ? null : fromIds(formula, tab.id, workbook.lists)
  const source = readSource(text, tab.name) ?? {
    sheet: typeof sourceSheet === 'string' ? sourceSheet : tab.name,
    range: typeof sourceRange === 'string' ? sourceRange : '#REF!',
  }
  const cols = workbook.lists.named(source.sheet)?.cols
  const letter = (col: unknown) => {
    const at = typeof col === 'string' ? (cols?.pos(col) ?? -1) : -1
    return at < 0 ? null : colLabel(at)
  }
  const series = isRecord(encoding) && {
    x: letter(encoding.x),
    y: Array.isArray(encoding.y) ? encoding.y.map(letter) : [],
  }
  const place = isRecord(position) && {
    anchor: anchorAt(workbook, tab, Number(position.x) || 0, Number(position.y) || 0),
    width: Math.round(Number(position.width) || DEFAULT_CHART_SIZE.width),
    height: Math.round(Number(position.height) || DEFAULT_CHART_SIZE.height),
  }
  return defined({
    type: value.chartType,
    title: value.title,
    header: value.hasHeader !== false,
    source: sheetPrefix(source.sheet) + source.range,
    ...series,
    ...place,
    options: value.options,
  })
}
