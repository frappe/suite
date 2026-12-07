import type { ViewSnapshot } from '../../core/view-model'
import type { CommentsSnapshot } from '../../engine/comments'
import type { CfRule } from '../../engine/cond-format'
import type { MergeSlice } from '../../engine/merge'
import type { ProtectionSheet } from '../../engine/protection'
import type { Slicer } from '../../engine/slicers'
import type { SheetFilter } from '../../engine/sortFilter'
import type { Rect } from '../../engine/types'
import type { ValidationRule } from '../../engine/validation'
import { cellId, parseCellId } from '../../utils/cells'
import type { Tab } from '../lists'
import type { HeldLine, Json, ObjectType, ObjectValue } from '../steps'
import { numberOf } from './objectIds'
import { orderOf, type ObjectKind, type Placed, type TabObjects, type TabState } from './objectKind'
import { idsOf, pointOf } from './places'
import { isRecord, plain, stored } from './values'

export const comments: ObjectKind = {
  read({ comments: store }, into) {
    into.eachTab(store?.snapshot(), (tab, threads) => {
      for (const [id, held] of Object.entries(threads)) {
        const at = parseCellId(id)
        const thread =
          typeof held === 'string' ? { resolved: false, thread: [{ text: held }] } : held
        if (at) into.atCell(tab, 'comment', pointOf(at.row, at.col), plain(thread))
      }
    })
  },
  write({ comments: store }, from) {
    from.restore<CommentsSnapshot[string]>(store, (objects) => objects.byCell('comment'))
  },
}

export const validation: ObjectKind = {
  read({ validation: store }, into) {
    into.eachTab(store?.snapshot(), (tab, rules) => {
      for (const [id, rule] of Object.entries(rules)) {
        const at = parseCellId(id)
        if (at) into.atCell(tab, 'validation', pointOf(at.row, at.col), plain(rule))
      }
    })
  },
  write({ validation: store }, from) {
    from.restore<Record<string, ValidationRule>>(store, (objects) => objects.byCell('validation'))
  },
}

const merges: ObjectKind = {
  read({ merge: store }, into) {
    into.eachTab(store?.snapshot(), (tab, { masterMap }) => {
      for (const { r, c, rowSpan, colSpan } of Object.values(masterMap)) {
        const rect = { r0: r, c0: c, r1: r + rowSpan - 1, c1: c + colSpan - 1 }
        into.atCell(tab, 'merge', rect, {})
      }
    })
  },
  write({ merge: store }, from) {
    from.restore(store, (objects) => mergesOf(objects.placed('merge')))
  },
}

function mergesOf(merges: Placed[]): MergeSlice {
  const slice: MergeSlice = { masterMap: {}, slaveMap: {} }
  for (const { rect } of merges) {
    const { r0, c0, r1, c1 } = rect
    if (r0 === r1 && c0 === c1) continue
    const master = cellId(r0, c0)
    slice.masterMap[master] = { r: r0, c: c0, rowSpan: r1 - r0 + 1, colSpan: c1 - c0 + 1 }
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) if (r !== r0 || c !== c0) slice.slaveMap[cellId(r, c)] = master
  }
  return slice
}

const protection: ObjectKind = {
  read({ protection: store }, into) {
    into.eachTab(store?.snapshot(), (tab, { locked, ranges }) => {
      if (locked) into.setting(tab, 'lock', { locked })
      for (const { id, description, ...rect } of ranges) {
        const range = idsOf(tab, rect)
        const value = range && { range, description }
        if (value) {
          const held = into.ids.at('protectedRange', tab, String(id))
          into.put(held, tab, 'protectedRange', value)
        }
      }
    })
  },
  write({ protection: store }, from) {
    from.restore(store, (objects): ProtectionSheet => ({
      locked: !!objects.setting('lock'),
      ranges: objects.placed('protectedRange').map(({ id, rect, value }) => ({
        ...rect,
        id: numberOf(id),
        description: String(value.description ?? ''),
      })),
    }))
  },
}

const filter: ObjectKind = {
  read({ sortFilter: store }, into) {
    into.eachTab(store?.snapshot(), (tab, held) => {
      const value = filterValue(tab, held)
      if (value) into.setting(tab, 'filter', value)
    })
  },
  write({ sortFilter: store }, from) {
    from.restore(store, (objects, { tab }) => filterOf(objects.placed('filter')[0], tab))
  },
}

function filterValue(tab: Tab, filter: unknown): ObjectValue | null {
  if (!isRecord(filter) || !isRect(filter.range) || !isRecord(filter.byCol)) return null
  const range = idsOf(tab, filter.range)
  const columns: Record<string, Json> = {}
  for (const [col, spec] of Object.entries(filter.byCol)) {
    const id = tab.cols.at(Number(col))
    if (id) columns[id] = plain(spec)
  }
  return range && { range, columns }
}

function filterOf(filter: Placed | undefined, tab: Tab): SheetFilter | null {
  if (!filter) return null
  const byCol: SheetFilter['byCol'] = {}
  const { columns } = filter.value
  for (const [id, spec] of Object.entries(isRecord(columns) ? columns : {})) {
    const col = tab.cols.pos(id)
    if (col >= 0) byCol[col] = stored(spec)
  }
  return { range: filter.rect, byCol }
}

function isRect(value: unknown): value is Rect {
  return isRecord(value) && [value.r0, value.c0, value.r1, value.c1].every(Number.isInteger)
}

const gridlines: ObjectKind = {
  read({ hiddenGridlines: store }, into) {
    into.eachTab(store?.snapshot(), (tab, hidden) => into.setting(tab, 'gridlines', { hidden }))
  },
  write({ hiddenGridlines: store }, from) {
    from.restore<boolean>(store, (objects) => (objects.setting('gridlines') ? true : null))
  },
}

const tabColors: ObjectKind = {
  read({ tabColors: store }, into) {
    into.eachTab(store?.snapshot(), (tab, color) => into.setting(tab, 'tabColor', { color }))
  },
  write({ tabColors: store }, from) {
    from.restore(store, (objects) => {
      const color = objects.setting('tabColor')?.color
      return typeof color === 'string' ? color : null
    })
  },
}

export const condFormat: ObjectKind = {
  read({ condFormat: store }, into) {
    into.eachTab(store?.snapshot(), (tab, rules) =>
      rules.forEach((rule, order) => {
        const value = ruleValue(tab, rule, order)
        const id = into.ids.numbered('condFormat', tab, rule.id)
        if (value) into.put(id, tab, 'condFormat', value)
      }),
    )
  },
  write({ condFormat: store }, from) {
    from.restore(store, (objects) => objects.inOrder('condFormat').map(ruleOf))
  },
}

function ruleValue(tab: Tab, rule: CfRule, order: number): ObjectValue | null {
  const { id: _id, range: rect, condition, ...rest } = rule
  const range = idsOf(tab, rect)
  if (!range) return null
  const value: ObjectValue = { range, order, ...plain(rest) }
  if (condition?.type === 'formula' && condition.value?.startsWith('=')) {
    value.formula = condition.value
    value.condition = { type: 'formula' }
  } else if (condition) value.condition = plain(condition)
  return value
}

function ruleOf({ id, rect, value }: Placed): CfRule {
  const { order: _order, formula, ...rest } = value
  const rule = stored<CfRule>({ ...rest, id: numberOf(id), range: rect })
  if (typeof formula === 'string') rule.condition = { type: 'formula', value: formula }
  return rule
}

const slicers: ObjectKind = {
  read({ slicers: store }, into) {
    into.eachTab(store?.snapshot(), (tab, held) =>
      held.forEach(({ id, col, x, y }, order) => {
        const at = tab.cols.at(col)
        const value = at && { col: at, x, y, order }
        if (value) into.put(into.ids.numbered('slicer', tab, id), tab, 'slicer', value)
      }),
    )
  },
  write({ slicers: store }, from) {
    from.restore(store, (objects, { tab }) =>
      objects
        .of('slicer')
        .sort(([, a], [, b]) => orderOf(a) - orderOf(b))
        .flatMap(([id, value]): Slicer[] => {
          const col = typeof value.col === 'string' ? tab.cols.pos(value.col) : -1
          const at = stored<{ x: number; y: number }>({ x: value.x, y: value.y })
          return col < 0 ? [] : [{ id: numberOf(id), col, ...at }]
        }),
    )
  },
}

const view: ObjectKind = {
  read({ view: store }, into) {
    into.eachTab(store?.snapshot(), (tab, held) => {
      for (const [type, value] of viewSettings(held)) into.setting(tab, type, value)
    })
  },
  write({ view: store }, from) {
    const shown = store?.snapshot() ?? {}
    from.restore(store, (objects, state) => viewOf(objects, state, shown[state.tab.name]))
  },
}

const VIEW_SETTINGS: readonly [ObjectType, Readonly<Record<string, string>>][] = [
  ['freeze', { rows: 'freezeRows', cols: 'freezeCols' }],
  ['defaultSize', { row: 'defaultRowH', col: 'defaultColW' }],
  ['extent', { rows: 'totalRows', cols: 'totalCols' }],
]

function viewSettings(view: unknown): [ObjectType, ObjectValue][] {
  if (!isRecord(view)) return []
  return VIEW_SETTINGS.flatMap(([type, fields]): [ObjectType, ObjectValue][] => {
    const value: ObjectValue = {}
    for (const [field, name] of Object.entries(fields)) {
      const held = view[name]
      if (typeof held === 'number' && held) value[field] = held
    }
    return Object.keys(value).length ? [[type, value]] : []
  })
}

function viewFields(type: ObjectType, value: ObjectValue) {
  const fields = VIEW_SETTINGS.find(([name]) => name === type)?.[1] ?? {}
  const held = Object.entries(fields).map(([field, name]) => [name, value[field]] as const)
  return Object.fromEntries(held.filter(([, size]) => typeof size === 'number'))
}

function viewOf(
  objects: TabObjects,
  { tab, rows, cols }: TabState,
  shown: unknown,
): Partial<ViewSnapshot> {
  const now = stored<Partial<ViewSnapshot>>(isRecord(shown) ? shown : {})
  const [tall, wide] = [sizesOf(tab.rows, rows), sizesOf(tab.cols, cols)]
  const view: Partial<ViewSnapshot> = {
    colW: wide.sizes,
    rowH: tall.sizes,
    hiddenRows: tall.hidden,
    hiddenCols: wide.hidden,
    manualRows: tall.manual,
    freezeRows: 0,
    freezeCols: 0,
  }
  for (const type of ['freeze', 'defaultSize', 'extent'] as const)
    Object.assign(view, viewFields(type, objects.setting(type) ?? {}))
  for (const name of ['totalRows', 'totalCols'] as const) {
    const total = Math.max(view[name] ?? 0, now[name] ?? 0)
    if (total) view[name] = total
  }
  if (now.zoom !== undefined) view.zoom = now.zoom
  return view
}

function sizesOf(line: Tab['rows'], held: readonly HeldLine[]) {
  const sizes: Record<number, number> = {}
  const hidden: number[] = []
  const manual: number[] = []
  for (const [id, , size] of held) {
    const at = line.pos(id)
    if (at < 0 || !size) continue
    if (size.size !== undefined) sizes[at] = size.size
    if (size.hidden) hidden.push(at)
    if (size.manual) manual.push(at)
  }
  return { sizes, hidden, manual }
}

export const TAB_KINDS: readonly ObjectKind[] = [
  comments,
  validation,
  merges,
  protection,
  filter,
  gridlines,
  tabColors,
  condFormat,
  slicers,
  view,
]
