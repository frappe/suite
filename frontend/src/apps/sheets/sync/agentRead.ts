import { checkReadSize, placer } from '../collab/agent'
import { toDayFirst } from '../core/date-order'
import { colLabel } from '../utils/cells'
import { MAX_COL, MAX_ROW } from '../utils/legacy-sheet'
import { chartShown } from './agentCharts'
import { a1, meets } from './agentFields'
import { refuse } from './agentRefusal'
import { ruleShown, validationShown } from './agentRules'
import type { Tab } from './lists'
import type { Box } from './objects'
import type { Json, ObjectValue, Style } from './steps'
import type { SharedWorkbook } from './workbook'

export interface ReadAsk {
  range?: string
  include?: unknown
}

type PlacedObject = { id: string; type: string; range?: string }

type Include = 'formats' | 'sizes' | 'merges' | 'objects'

const INCLUDES: ReadonlySet<string> = new Set(['formats', 'sizes', 'merges', 'objects'])
const FORMAT_CELLS_MAX = 100_000
const RANGE_MAX = 300
const CELLS = /^([A-Z]{1,3})?([0-9]{1,7})?(?::([A-Z]{1,3})?([0-9]{1,7})?)?$/
const OUTLINED: ReadonlySet<string> = new Set(['merge', 'protectedRange', 'freeze', 'lock'])

export interface Area {
  tab: Tab
  box: Box
  isWhole: boolean
}

export interface AreaAsk {
  areas: Area[]
  includes: Include[]
  isRanged: boolean
}

type Place = ReturnType<typeof placer>

interface ReadSheet {
  name: string
  start?: string
  rows: string[][]
  formats?: Record<string, Style>
  sizes?: { rows: Record<string, Json>; cols: Record<string, Json> }
  merges?: string[]
  objects?: (PlacedObject & { value: Record<string, unknown> })[]
}

function colOf(letters: string): number {
  let col = 0
  for (let at = 0; at < letters.length; at++) col = col * 26 + letters.charCodeAt(at) - 64
  return col - 1
}

export { a1 }

const isInside = ([top, left, bottom, right]: Box, row: number, col: number) =>
  row >= top && row <= bottom && col >= left && col <= right

function wholeArea(tab: Tab): Area {
  return { tab, box: [0, 0, MAX_ROW - 1, MAX_COL - 1], isWhole: true }
}

export function areaOf(workbook: SharedWorkbook, range: unknown): Area {
  if (typeof range !== 'string' || !range || range.length > RANGE_MAX) refuse('range')
  const bang = range.lastIndexOf('!')
  const quoted = bang < 0 ? range : range.slice(0, bang)
  const name = /^'(.*)'$/.exec(quoted)?.[1]?.replaceAll("''", "'") ?? quoted
  const tab = workbook.lists.named(name) ?? refuse('no_sheet', name)
  if (bang < 0) return wholeArea(tab)
  const [, firstCol, firstRow, lastCol, lastRow] =
    CELLS.exec(range.slice(bang + 1).toUpperCase()) ?? []
  const hasColon = range.includes(':', bang)
  const isCells = !!(firstCol && firstRow) && (!hasColon || !!(lastCol && lastRow))
  const isCols = hasColon && !!(firstCol && lastCol) && !firstRow && !lastRow
  const isRows = hasColon && !!(firstRow && lastRow) && !firstCol && !lastCol
  if (!isCells && !isCols && !isRows) refuse('range')
  const rows = isCols ? [1, MAX_ROW] : [Number(firstRow), Number(lastRow ?? firstRow)]
  const cols = isRows ? [0, MAX_COL - 1] : [colOf(firstCol!), colOf(lastCol ?? firstCol!)]
  const box: Box = [
    Math.min(...rows) - 1,
    Math.min(...cols),
    Math.max(...rows) - 1,
    Math.max(...cols),
  ]
  if (box[0] < 0 || box[2] >= MAX_ROW || box[3] >= MAX_COL) refuse('range')
  return { tab, box, isWhole: false }
}

function includesOf(include: unknown): Include[] {
  if (include === undefined || include === null) return []
  if (typeof include !== 'string') refuse('include')
  const asked = include.split(',')
  if (!asked.every((one): one is Include => INCLUDES.has(one))) refuse('include')
  return asked
}

function typedRows(workbook: SharedWorkbook, tab: Tab, box: Box, place: Place): string[][] {
  const asTyped = workbook.dateOrder === 'dmy' ? toDayFirst : (text: string) => text
  const rows: string[][] = []
  for (const { row, col, text } of workbook.typedCells(tab.id))
    if (isInside(box, row, col)) place(rows, row - box[0], col - box[1], asTyped(text))
  return rows
}

function cropped(rows: readonly string[][], [top, left, bottom, right]: Box): string[][] {
  const kept = rows.slice(top, bottom + 1).map((row) => {
    const cells = row.slice(left, right + 1)
    while (cells.length && cells.at(-1) === '') cells.pop()
    return cells
  })
  while (kept.length && !kept.at(-1)!.length) kept.pop()
  return kept
}

function usedBox(workbook: SharedWorkbook, tab: Tab): Box | null {
  let box: Box | null = null
  for (const { row, col } of workbook.typedCells(tab.id))
    box = box
      ? [Math.min(box[0], row), Math.min(box[1], col), Math.max(box[2], row), Math.max(box[3], col)]
      : [row, col, row, col]
  return box
}

type Spot = [row: number, col: number]

function lookedSpots(workbook: SharedWorkbook, tab: Tab, used: Box | null): Spot[] {
  const { cells, rows, cols } = workbook.styledPlaces(tab.id)
  const rowRange = [...cells.map(([row]) => row), ...rows]
  const colRange = [...cells.map(([, col]) => col), ...cols]
  if (used) {
    rowRange.push(used[0], used[2])
    colRange.push(used[1], used[3])
  }
  const least = (list: number[]) => list.reduce((low, at) => Math.min(low, at), 0)
  const most = (list: number[]) => list.reduce((high, at) => Math.max(high, at), 0)
  const [top, bottom, left, right] = [
    least(rowRange),
    most(rowRange),
    least(colRange),
    most(colRange),
  ]
  const spots = [...cells]
  for (const row of rows) for (let col = left; col <= right; col++) spots.push([row, col])
  for (const col of cols) for (let row = top; row <= bottom; row++) spots.push([row, col])
  return spots
}

function formatsIn(workbook: SharedWorkbook, { tab, box, isWhole }: Area) {
  const open = isWhole || box[2] === MAX_ROW - 1 || box[3] === MAX_COL - 1
  const used = open ? usedBox(workbook, tab) : box
  const formats: Record<string, Style> = {}
  const spots = open
    ? lookedSpots(workbook, tab, used).filter(([row, col]) => isInside(box, row, col))
    : []
  const dense = used && [
    Math.max(box[0], used[0]),
    Math.max(box[1], used[1]),
    Math.min(box[2], used[2]),
    Math.min(box[3], used[3]),
  ]
  const denseCells = dense
    ? Math.max(0, dense[2] - dense[0] + 1) * Math.max(0, dense[3] - dense[1] + 1)
    : 0
  if (denseCells + spots.length > FORMAT_CELLS_MAX) refuse('too_large_range', tab.name)
  const add = (row: number, col: number) => {
    const style = workbook.style(tab.id, tab.rows.at(row) ?? '', tab.cols.at(col) ?? '')
    if (Object.keys(style).length) formats[colLabel(col) + (row + 1)] = style
  }
  if (dense)
    for (let row = dense[0]; row <= dense[2]; row++)
      for (let col = dense[1]; col <= dense[3]; col++) add(row, col)
  for (const [row, col] of spots) add(row, col)
  return formats
}

function sizesIn(workbook: SharedWorkbook, { tab, box }: Area) {
  const sized = (axis: 'row' | 'col') => {
    const line = axis === 'row' ? tab.rows : tab.cols
    const [first, last] = axis === 'row' ? [box[0], box[2]] : [box[1], box[3]]
    const found: [number, Json][] = []
    for (const [id, size] of workbook.lineSizes(tab.id, axis)) {
      const pos = line.pos(id)
      if (pos >= first && pos <= last && Object.keys(size).length) found.push([pos, { ...size }])
    }
    found.sort(([a], [b]) => a - b)
    return Object.fromEntries(
      found.map(([pos, size]) => [axis === 'row' ? String(pos + 1) : colLabel(pos), size]),
    )
  }
  return { rows: sized('row'), cols: sized('col') }
}

function mergesIn(workbook: SharedWorkbook, { tab, box }: Area): string[] {
  return workbook
    .merges(tab.id)
    .filter((merge) => meets(merge, box))
    .map(a1)
}

function shownValue(workbook: SharedWorkbook, tab: Tab, type: string, value: ObjectValue) {
  if (type === 'chart') return chartShown(workbook, tab, value)
  if (type === 'condFormat') return ruleShown(workbook, tab, value)
  if (type === 'validation') return validationShown(workbook, value)
  return value
}

function objectsIn(workbook: SharedWorkbook, { tab, box }: Area): ReadSheet['objects'] {
  return workbook.objects(tab.id).flatMap(([id, type, { range, ...value }]) => {
    if (type === 'merge') return []
    const placed = range ? workbook.range(tab.id, range) : null
    if (range && (!placed || !meets(placed, box))) return []
    const shown = shownValue(workbook, tab, type, value)
    const object: NonNullable<ReadSheet['objects']>[number] = { id, type, value: shown }
    if (placed) object.range = a1(placed)
    return [object]
  })
}

export function areasOf(workbook: SharedWorkbook, { range, include }: ReadAsk): AreaAsk {
  const includes = includesOf(include)
  if (range !== undefined) return { areas: [areaOf(workbook, range)], includes, isRanged: true }
  return { areas: workbook.lists.live().map(wholeArea), includes, isRanged: false }
}

export function areaRead(
  workbook: SharedWorkbook,
  { areas, includes, isRanged }: AreaAsk,
  shown?: readonly { name: string; rows: string[][] }[],
): ReadSheet[] {
  if (!shown && !isRanged) checkReadSize(areas.map(({ tab }) => workbook.typedWidths(tab.id)))
  const place = placer()
  return areas.map((area) => {
    const { tab, box } = area
    const rows = shown
      ? cropped(shown.find(({ name }) => name === tab.name)?.rows ?? [], box)
      : typedRows(workbook, tab, box, place)
    const sheet: ReadSheet = { name: tab.name, rows }
    if (isRanged) sheet.start = colLabel(box[1]) + (box[0] + 1)
    if (includes.includes('formats')) sheet.formats = formatsIn(workbook, area)
    if (includes.includes('sizes')) sheet.sizes = sizesIn(workbook, area)
    if (includes.includes('merges')) sheet.merges = mergesIn(workbook, area)
    if (includes.includes('objects')) sheet.objects = objectsIn(workbook, area)
    return sheet
  })
}

export function described(workbook: SharedWorkbook) {
  return workbook.lists.live().map((tab) => {
    const objects = workbook.objects(tab.id)
    const placed = (type: string) =>
      objects.flatMap(([, held, { range }]) => {
        const box = held === type && range ? workbook.range(tab.id, range) : null
        return box ? [a1(box)] : []
      })
    const setting = (type: string) => objects.find(([, held]) => held === type)?.[2] ?? {}
    const freeze = setting('freeze')
    const used = usedBox(workbook, tab)
    return {
      name: tab.name,
      used: used && a1(used),
      frozen: {
        rows: typeof freeze.rows === 'number' ? freeze.rows : 0,
        cols: typeof freeze.cols === 'number' ? freeze.cols : 0,
      },
      merges: workbook.merges(tab.id).map(a1),
      protected: placed('protectedRange'),
      locked: setting('lock').locked === true,
      objects: objects.flatMap(([id, type, { range }]) => {
        if (OUTLINED.has(type)) return []
        const box = range ? workbook.range(tab.id, range) : null
        const object: PlacedObject = { id, type }
        if (box) object.range = a1(box)
        return [object]
      }),
    }
  })
}
