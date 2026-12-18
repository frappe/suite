import type { Value } from '../collab/agent'
import type { CfRule, CfSnapshot } from '../engine/cond-format'
import { newItemNumber } from '../engine/item-id'
import { shownRule, typedRule, type RuleOperator, type ValidationRule } from '../engine/validation'
import { cellId } from '../utils/cells'
import { asText, colorsOf, defined, hasOnly, known, meets, type Fields } from './agentFields'
import { heldObject, objectRect, shownStore, storedShape } from './agentObjects'
import { refuseField } from './agentRefusal'
import type { Group, StepsBuild } from './agentSteps'
import { heldStore } from './editor/glueStores'
import { numberOf } from './editor/objectIds'
import { isRecord, stored } from './editor/values'
import type { Tab } from './lists'
import { fromIds } from './refs'
import type { Edit } from './session/types'
import type { ObjectValue } from './steps'
import type { SharedWorkbook } from './workbook'

type RuleLook = Omit<CfRule, 'id' | 'range'>

const RULE_FIELDS = ['kind', 'condition', 'format', 'scale', 'bar', 'icons'] as const
const VALIDATION_FIELDS = [
  'type',
  'options',
  'colors',
  'operator',
  'min',
  'max',
  'message',
  'severity',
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
const MESSAGE_MAX = 1000
const CONDITION_MAX = 8000

function conditionOf(given: unknown): NonNullable<CfRule['condition']> {
  if (!isRecord(given) || !hasOnly(given, ['type', 'value', 'value2'])) refuseField('condition')
  const { type } = given
  if (typeof type !== 'string' || !CONDITIONS.includes(type)) refuseField('condition')
  if (NO_VALUE.includes(type)) {
    if (given.value !== undefined || given.value2 !== undefined) refuseField('condition')
    return { type }
  }
  const value = asText(given.value, 'condition', CONDITION_MAX)
  if (type === 'formula' && !value.startsWith('=')) refuseField('condition')
  if (type !== 'between') {
    if (given.value2 !== undefined) refuseField('condition')
    return { type, value }
  }
  return { type, value, value2: asText(given.value2, 'condition', CONDITION_MAX) }
}

function kindLook(step: Fields, field: 'scale' | 'bar' | 'icons'): RuleLook {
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

function ruleLook(step: Fields): RuleLook {
  const { kind } = step
  if (kind === 'color-scale') return kindLook(step, 'scale')
  if (kind === 'data-bar') return kindLook(step, 'bar')
  if (kind === 'icon-set') return kindLook(step, 'icons')
  if (kind !== undefined) refuseField('kind')
  for (const other of ['scale', 'bar', 'icons'] as const)
    if (step[other] !== undefined) refuseField('kind')
  const condition = conditionOf(step.condition)
  const format = colorsOf(step.format, ['color', 'backgroundColor'], 'format')
  if (!Object.keys(format).length) refuseField('format')
  return { condition, format }
}

function stepFieldsOf({ kind, condition, format, scale, bar, icons }: RuleLook): Fields {
  const colors = scale && defined({ ...scale, variant: undefined, midPercent: undefined })
  return defined({
    kind,
    condition: condition && conditionFields(condition),
    format,
    scale: colors,
    bar,
    icons: icons && { set: icons.set },
  })
}

function conditionFields({ type, value, value2 }: NonNullable<CfRule['condition']>): Fields {
  if (NO_VALUE.includes(type)) return { type }
  return defined({ type, value, value2: type === 'between' ? value2 : undefined })
}

function ordered(made: Edit[], order: number): Edit[] {
  return made.map((edit) =>
    edit.op === 'put' && edit.value ? { ...edit, value: { ...edit.value, order } } : edit,
  )
}

function ruleEdits(build: StepsBuild, tab: Tab, rule: CfRule, order: number): Edit[] {
  const made = build.objects({ condFormat: shownStore({ [tab.name]: [rule] }) }, tab)
  return ordered(made, order)
}

function orderOf(value: ObjectValue): number {
  return typeof value.order === 'number' ? value.order : 0
}

export function addRule(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', ...RULE_FIELDS])
  const look = ruleLook(step)
  const area = build.area(step, group)
  const range = objectRect(build, area, group)
  const orders = build.workbook
    .objects(area.tab.id)
    .flatMap(([, type, value]) => (type === 'condFormat' ? [orderOf(value)] : []))
  const order = orders.length ? Math.max(...orders) + 1 : 0
  return ruleEdits(build, area.tab, { ...look, id: newItemNumber(), range }, order)
}

export function updateRule(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'id', 'range', ...RULE_FIELDS])
  const held = heldObject(build, step, 'condFormat', group)
  const condFormat = heldStore<CfSnapshot>({})
  storedShape(build, held.tab, { condFormat })
  const rules = condFormat.snapshot()[held.tab.name] ?? []
  const rule = rules.find(({ id }) => id === numberOf(held.id)) ?? refuseField('id')
  const isOtherKind = step.kind !== undefined && step.kind !== rule.kind
  const hasLook = RULE_FIELDS.some((field) => step[field] !== undefined)
  const look = hasLook && ruleLook(isOtherKind ? step : { ...stepFieldsOf(rule), ...step })
  let { range } = rule
  if (step.range !== undefined) {
    const area = build.area(step, group)
    if (area.tab !== held.tab) refuseField('range')
    range = objectRect(build, area, group)
  }
  const next: CfRule = look ? { id: rule.id, range, ...look } : { ...rule, range }
  return ruleEdits(build, build.pendingTab(held.tab), next, orderOf(held.value))
}

function validationOf(step: Fields, build: StepsBuild): ValidationRule {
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
  return typedRule(rule, build.workbook.dateOrder)
}

function boundOf(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) refuseField(field)
  return value
}

export function setValidation(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', ...VALIDATION_FIELDS])
  const rule = validationOf(step, build)
  const area = build.area(step, group)
  const rect = objectRect(build, area, group)
  const cells: [row: number, col: number][] = []
  for (let row = rect.r0; row <= rect.r1; row++)
    for (let col = rect.c0; col <= rect.c1; col++) cells.push([row, col])
  build.count(cells.length)
  const tab = build.pendingTab(area.tab)
  if (rule.type === 'checkbox') {
    const isBlank = (row: number, col: number) =>
      !build.workbook.cellText(tab.id, tab.rows.at(row) ?? '', tab.cols.at(col) ?? '')
    const rows: Value[][] = []
    for (const [row, col] of cells) {
      const values = (rows[row - rect.r0] ??= [])
      values[col - rect.c0] = isBlank(row, col) ? 'FALSE' : null
    }
    build.typist.type(tab, { row: rect.r0, col: rect.c0 }, rows)
  }
  const rules = Object.fromEntries(cells.map(([row, col]) => [cellId(row, col), rule]))
  return build.objects({ validation: shownStore({ [tab.name]: rules }) }, tab)
}

export function clearValidation(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range'])
  const { tab, box } = build.area(step, group)
  return build
    .held(tab, 'validation')
    .flatMap(([id, held]): Edit[] =>
      held && meets(held, box)
        ? [{ op: 'put', sheet: tab.id, type: 'validation', id, value: null }]
        : [],
    )
}

export function ruleShown(workbook: SharedWorkbook, tab: Tab, value: ObjectValue): Fields {
  const { order: _order, formula, ...rest } = value
  const look = stored<RuleLook>(rest)
  if (formula !== undefined)
    look.condition = { type: 'formula', value: fromIds(formula, tab.id, workbook.lists) }
  return stepFieldsOf(look)
}

export function validationShown(workbook: SharedWorkbook, value: ObjectValue): Fields {
  const rule = shownRule(stored<ValidationRule>(value), workbook.dateOrder)
  const { dateOrder: _dateOrder, ...shown } = rule ?? { type: '' }
  return defined({ ...shown })
}
