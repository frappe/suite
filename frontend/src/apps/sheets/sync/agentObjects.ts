import { COL_HEADER_H, ROW_HEADER_W } from '../canvas/constants'
import type { DateOrder } from '../core/date-order'
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../core/view-model'
import { CHART_AGGREGATIONS, CHART_TYPES, type ChartOptions } from '../engine/charts'
import type { CfRule } from '../engine/cond-format'
import { typedRule, type RuleOperator, type ValidationRule } from '../engine/validation'
import { colLabel } from '../utils/cells'
import { MAX_COL, MAX_ROW } from '../utils/legacy-sheet'
import { refuseField } from './agentRefusal'
import { readSource } from './editor/places'
import { isRecord } from './editor/values'
import type { Axis } from './ids'
import type { Tab } from './lists'
import { fromIds } from './refs'
import type { ObjectValue } from './steps'
import type { SharedWorkbook } from './workbook'

type Fields = Record<string, unknown>
export type RuleLook = Pick<CfRule, 'kind' | 'condition' | 'format' | 'scale' | 'bar' | 'icons'>

export const RULE_FIELDS = ['kind', 'condition', 'format', 'scale', 'bar', 'icons'] as const
export const VALIDATION_FIELDS = [
  'type',
  'options',
  'colors',
  'operator',
  'min',
  'max',
  'message',
  'severity',
] as const
export const CHART_FIELDS = [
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

const CONDITIONS = [
  'gt',
  'lt',
  'gte',
  'lte',
  'eq',
  'neq',
  'between',
  'contains',
  'notcontains',
  'empty',
  'notempty',
  'formula',
]
const NO_VALUE = ['empty', 'notempty']
const ICON_SETS = ['arrows3', 'circles3', 'traffic3']
const OPERATORS: RuleOperator[] = ['between', 'not_between', 'gt', 'gte', 'lt', 'lte', 'eq', 'neq']
const TWO_BOUNDS: RuleOperator[] = ['between', 'not_between']
const RULE_TYPE_FIELDS = new Map([
  ['list', ['options', 'colors']],
  ['number', ['operator', 'min', 'max']],
  ['text_length', ['operator', 'min', 'max']],
  ['checkbox', []],
])
const OPTIONS_MAX = 500
const TEXT_MAX = 200
const MESSAGE_MAX = 1000
const CHART_SIDES: [number, number] = [80, 4000]
const CHART_FLAGS = ['stacked', 'smooth', 'showLegend', 'dataLabels', 'gridLines'] as const

const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const hasOnly = (value: Fields, fields: readonly string[]) =>
  Object.keys(value).every((field) => fields.includes(field))

function asText(value: unknown, field: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string' || value.length > TEXT_MAX) refuseField(field)
  return value
}

function conditionOf(given: unknown): NonNullable<CfRule['condition']> {
  if (!isRecord(given) || !hasOnly(given, ['type', 'value', 'value2'])) refuseField('condition')
  const { type } = given
  if (typeof type !== 'string' || !CONDITIONS.includes(type)) refuseField('condition')
  if (NO_VALUE.includes(type)) {
    if (given.value !== undefined || given.value2 !== undefined) refuseField('condition')
    return { type }
  }
  const value = asText(given.value, 'condition')
  if (type === 'formula' && !value.startsWith('=')) refuseField('condition')
  if (type !== 'between') {
    if (given.value2 !== undefined) refuseField('condition')
    return { type, value }
  }
  return { type, value, value2: asText(given.value2, 'condition') }
}

function colorsOf(given: unknown, fields: readonly string[], field: string) {
  if (!isRecord(given) || !hasOnly(given, fields)) refuseField(field)
  const colors: Record<string, string> = {}
  for (const [name, color] of Object.entries(given)) {
    if (!isHex(color)) refuseField(field)
    colors[name] = color
  }
  return colors
}

function lookOf(step: Fields, field: 'scale' | 'bar' | 'icons'): RuleLook {
  for (const other of RULE_FIELDS)
    if (other !== 'kind' && other !== field && step[other] !== undefined) refuseField(other)
  const given = step[field]
  if (field === 'bar') {
    const { color } = colorsOf(given, ['color'], 'bar')
    if (!color) refuseField('bar')
    return { kind: 'data-bar', bar: { color } }
  }
  if (field === 'icons') {
    if (!isRecord(given) || !hasOnly(given, ['set'])) refuseField('icons')
    if (typeof given.set !== 'string' || !ICON_SETS.includes(given.set)) refuseField('icons')
    return { kind: 'icon-set', icons: { set: given.set, thresholds: [0.33, 0.66] } }
  }
  if (!isRecord(given)) refuseField('scale')
  const { variant, ...colors } = given
  const { minColor, midColor, maxColor } = colorsOf(
    colors,
    ['minColor', 'midColor', 'maxColor'],
    'scale',
  )
  const isThree = variant === '3color' || (variant === undefined && !!midColor)
  if (!minColor || !maxColor || (isThree && !midColor)) refuseField('scale')
  if (variant !== undefined && variant !== '2color' && variant !== '3color') refuseField('scale')
  if (!isThree && midColor) refuseField('scale')
  const scale = isThree
    ? { variant: '3color', minColor, midColor, maxColor, midPercent: 0.5 }
    : { variant: '2color', minColor, maxColor }
  return { kind: 'color-scale', scale }
}

export function ruleLook(step: Fields): RuleLook {
  const { kind } = step
  if (kind === 'color-scale') return lookOf(step, 'scale')
  if (kind === 'data-bar') return lookOf(step, 'bar')
  if (kind === 'icon-set') return lookOf(step, 'icons')
  if (kind !== undefined) refuseField('kind')
  for (const other of ['scale', 'bar', 'icons'] as const)
    if (step[other] !== undefined) refuseField('kind')
  const condition = conditionOf(step.condition)
  const format = colorsOf(step.format, ['color', 'backgroundColor'], 'format')
  if (!Object.keys(format).length) refuseField('format')
  return { condition, format }
}

export const hasLook = (step: Fields) => RULE_FIELDS.some((field) => step[field] !== undefined)

function boundOf(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) refuseField(field)
  return value
}

export function validationOf(step: Fields, order: DateOrder): ValidationRule {
  const { type, message, severity } = step
  const rule: ValidationRule = { type: String(type) }
  if (type === 'list') {
    const { options } = step
    if (!Array.isArray(options) || !options.length || options.length > OPTIONS_MAX)
      refuseField('options')
    const texts = options.map((option) => asText(option, 'options'))
    if (texts.some((text) => !text)) refuseField('options')
    rule.options = texts
    if (step.colors !== undefined) rule.colors = colorsOf(step.colors, texts, 'colors')
  } else if (type === 'number' || type === 'text_length') {
    rule.operator = OPERATORS.find((one) => one === step.operator) ?? refuseField('operator')
    rule.min = boundOf(step.min, 'min')
    if (TWO_BOUNDS.includes(rule.operator)) rule.max = boundOf(step.max, 'max')
    else if (step.max !== undefined) refuseField('max')
  } else if (type !== 'checkbox') refuseField('type')
  const allowed = RULE_TYPE_FIELDS.get(rule.type) ?? []
  for (const field of ['options', 'colors', 'operator', 'min', 'max'])
    if (step[field] !== undefined && !allowed.includes(field)) refuseField(field)
  if (message !== undefined) {
    if (typeof message !== 'string' || !message || message.length > MESSAGE_MAX)
      refuseField('message')
    rule.message = message
  }
  if (severity !== undefined) {
    if (severity !== 'reject' && severity !== 'warn') refuseField('severity')
    rule.severity = severity
  }
  return typedRule(rule, order)
}

export function chartSide(value: unknown, field: string): number {
  const [least, most] = CHART_SIDES
  if (typeof value !== 'number' || !Number.isInteger(value) || value < least || value > most)
    refuseField(field)
  return value
}

export function chartTypeOf(value: unknown): string {
  if (typeof value !== 'string' || !CHART_TYPES.some((type) => type === value)) refuseField('type')
  return value
}

export function chartOptionsOf(given: unknown): ChartOptions {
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
    if (!Array.isArray(colorScheme) || colorScheme.length > 20 || !colorScheme.every(isHex))
      refuseField('options')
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

export function pixelsAt(workbook: SharedWorkbook, tab: Tab, row: number, col: number) {
  return {
    x: ROW_HEADER_W + edgeOf(workbook, tab, 'col', col),
    y: COL_HEADER_H + edgeOf(workbook, tab, 'row', row),
  }
}

function anchorAt(workbook: SharedWorkbook, tab: Tab, x: number, y: number): string {
  const col = lineAt(workbook, tab, 'col', x - ROW_HEADER_W)
  const row = lineAt(workbook, tab, 'row', y - COL_HEADER_H)
  return colLabel(col) + (row + 1)
}

export function sheetRef(name: string): string {
  return /^[A-Za-z_][\w.]*$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`
}

function chartShown(workbook: SharedWorkbook, tab: Tab, value: ObjectValue) {
  const { formula, encoding, position, sourceSheet, sourceRange, ...rest } = value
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
    width: position.width,
    height: position.height,
  }
  return { ...rest, source: `${sheetRef(source.sheet)}!${source.range}`, ...series, ...place }
}

function ruleShown(workbook: SharedWorkbook, tab: Tab, value: ObjectValue) {
  const { formula, ...rest } = value
  if (formula === undefined) return rest
  const typed = fromIds(formula, tab.id, workbook.lists)
  return { ...rest, condition: { type: 'formula', value: typed } }
}

export function shownValue(
  workbook: SharedWorkbook,
  tab: Tab,
  type: string,
  value: ObjectValue,
): Record<string, unknown> {
  if (type === 'chart') return chartShown(workbook, tab, value)
  if (type === 'condFormat') return ruleShown(workbook, tab, value)
  return value
}
