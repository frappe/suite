import type { GlueStores } from '../../collab/stores'
import type { Format, FormatsEngine, FormatWrite } from '../../engine/formats'
import { definedNameFormula } from '../../engine/named-ranges'
import { parseA1Range } from '../../engine/ref-remap'
import { parseCellId } from '../../utils/cells'
import { toRuns, type Axis, type Run } from '../ids'
import type { Lists, Tab } from '../lists'
import type { SizeStep, Style } from '../steps'
import type { PageEdit } from './messages'
import { ObjectIds } from './objectIds'
import type { StoreObject } from './objectKind'
import { readSource } from './places'
import { readObjects } from './storeObjects'
import { isRecord, plain } from './values'

export type EditorStores = GlueStores & { formats: FormatsEngine }

interface Baseline {
  objects: Map<string, { object: StoreObject; key: string }>
  sizes: Map<string, SizeStep['set']>
  names: Map<string, { name: string; formula: string; key: string }>
}

type Ranges = [Run[] | null, Run[] | null][]

export class StoreEdits {
  readonly ids = new ObjectIds()
  private readonly takeWrites: () => FormatWrite[]
  private held: Baseline = { objects: new Map(), sizes: new Map(), names: new Map() }

  constructor(private readonly stores: EditorStores) {
    this.takeWrites = stores.formats.trackWrites()
  }

  settle(lists: Lists): void {
    this.held = this.read(lists)
    this.takeWrites()
  }

  forgetFormats(): void {
    this.takeWrites()
  }

  take(lists: Lists): PageEdit[] {
    const now = this.read(lists)
    const { held } = this
    this.held = now
    return [
      ...formatEdits(this.takeWrites(), lists, this.inPivot()),
      ...sizeEdits(held.sizes, now.sizes, lists),
      ...objectEdits(held.objects, now.objects, lists),
      ...nameEdits(held.names, now.names),
    ]
  }

  private read(lists: Lists): Baseline {
    const objects = new Map<string, { object: StoreObject; key: string }>()
    for (const [id, object] of readObjects(this.stores, lists, this.ids))
      objects.set(id, { object, key: objectKey(object, lists) })
    const names = new Map<string, { name: string; formula: string; key: string }>()
    for (const entry of Object.values(this.stores.namedRanges?.snapshot().entries ?? {})) {
      const formula = definedNameFormula(entry)
      const key = sourceKey(`=${formula}`, entry.sheet, lists)
      if (key) names.set(entry.name.toLowerCase(), { name: entry.name, formula, key })
    }
    return { objects, names, sizes: readSizes(this.stores, lists) }
  }

  private inPivot(): (tab: string, row: number, col: number) => boolean {
    const areas = (this.stores.pivot?.list() ?? []).flatMap(({ outputSheet, _extent }) =>
      _extent ? [{ tab: outputSheet, ..._extent }] : [],
    )
    return (tab, row, col) =>
      areas.some(
        ({ tab: name, r0, c0, r1, c1 }) =>
          name === tab && row >= r0 && row <= r1 && col >= c0 && col <= c1,
      )
  }
}

function sourceKey(formula: unknown, home: string, lists: Lists): string | null {
  const source = readSource(formula, home)
  const tab = source && lists.named(source.sheet)
  const rect = parseA1Range(source?.range)
  if (!tab || !rect) return null
  const rows = [rect.r0, rect.r1].map((at) => (at === null ? null : tab.rows.at(at)))
  return JSON.stringify([tab.id, rows, tab.cols.at(rect.c0), tab.cols.at(rect.c1)])
}

function objectKey({ sheet, type, value }: StoreObject, lists: Lists): string {
  if (type !== 'chart' && type !== 'pivot') return JSON.stringify([sheet, value])
  const { formula, ...rest } = value
  const home = lists.tab(sheet)?.name ?? ''
  return JSON.stringify([sheet, sourceKey(formula, home, lists) ?? formula, rest])
}

function objectEdits(
  held: Baseline['objects'],
  now: Baseline['objects'],
  lists: Lists,
): PageEdit[] {
  const edits: PageEdit[] = []
  for (const [id, { object }] of held) {
    const { sheet, type } = object
    if (!now.has(id) && lists.tab(sheet)) edits.push({ op: 'put', id, sheet, type, value: null })
  }
  for (const [id, { object, key }] of now)
    if (held.get(id)?.key !== key) edits.push({ op: 'put', id, ...object })
  return edits
}

function nameEdits(held: Baseline['names'], now: Baseline['names']): PageEdit[] {
  const gone = [...held].filter(([id]) => !now.has(id))
  const changed = [...now].filter(([id, { key }]) => held.get(id)?.key !== key)
  return [
    ...gone.map(([, { name }]): PageEdit => ({ op: 'name', name, formula: null })),
    ...changed.map(([, { name, formula }]): PageEdit => ({ op: 'name', name, formula })),
  ]
}

function readSizes({ view }: GlueStores, lists: Lists): Baseline['sizes'] {
  const sizes: Baseline['sizes'] = new Map()
  for (const [name, snapshot] of Object.entries(view?.snapshot() ?? {})) {
    const tab = lists.named(name)
    if (!tab || !isRecord(snapshot)) continue
    const note = (axis: Axis, at: number, set: SizeStep['set']) => {
      const id = (axis === 'row' ? tab.rows : tab.cols).at(at)
      const key = `${tab.id}|${axis}|${id}`
      if (id) sizes.set(key, { ...sizes.get(key), ...set })
    }
    const each = (value: unknown, visit: (at: number, size: number) => void) => {
      if (Array.isArray(value)) for (const at of value) visit(Number(at), 0)
      else if (isRecord(value))
        for (const [at, size] of Object.entries(value)) visit(Number(at), Number(size))
    }
    each(snapshot.rowH, (at, size) => note('row', at, { size }))
    each(snapshot.colW, (at, size) => note('col', at, { size }))
    each(snapshot.hiddenRows, (at) => note('row', at, { hidden: true }))
    each(snapshot.hiddenCols, (at) => note('col', at, { hidden: true }))
    each(snapshot.manualRows, (at) => note('row', at, { manual: true }))
  }
  return sizes
}

const isAxis = (text: string | undefined): text is Axis => text === 'row' || text === 'col'

function sizeEdits(held: Baseline['sizes'], now: Baseline['sizes'], lists: Lists): PageEdit[] {
  const groups = new Map<
    string,
    { sheet: string; axis: Axis; set: SizeStep['set']; ids: string[] }
  >()
  for (const key of new Set([...held.keys(), ...now.keys()])) {
    const [sheet = '', axis, id = ''] = key.split('|')
    const [was, is] = [held.get(key) ?? {}, now.get(key) ?? {}]
    const set: SizeStep['set'] = {}
    if (was.size !== is.size) set.size = is.size ?? null
    if (was.hidden !== is.hidden) set.hidden = is.hidden ?? null
    if (was.manual !== is.manual) set.manual = is.manual ?? null
    if (!Object.keys(set).length || !lists.tab(sheet) || !isAxis(axis)) continue
    const group = JSON.stringify([sheet, axis, set])
    const known = groups.get(group)
    if (known) known.ids.push(id)
    else groups.set(group, { sheet, axis, set, ids: [id] })
  }
  return [...groups.values()].map(({ ids, ...edit }) => ({ op: 'size', ...edit, ids: toRuns(ids) }))
}

interface FormatChange {
  set: Style
  unset: string[]
}

function changeOf(was: Format = {}, now: Format = {}): FormatChange | null {
  const set: Record<string, unknown> = {}
  const unset: string[] = []
  for (const prop of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (JSON.stringify(was[prop]) === JSON.stringify(now[prop])) continue
    if (now[prop] === undefined) unset.push(prop)
    else set[prop] = now[prop]
  }
  return Object.keys(set).length || unset.length ? { set: plain(set), unset } : null
}

function formatEdits(
  writes: readonly FormatWrite[],
  lists: Lists,
  inPivot: (tab: string, row: number, col: number) => boolean,
): PageEdit[] {
  const groups = new Map<string, { tab: Tab; change: FormatChange; places: FormatWrite[] }>()
  const layers = ['cols', 'rows', 'cells']
  for (const write of [...writes].sort(
    (a, b) => layers.indexOf(a.layer) - layers.indexOf(b.layer),
  )) {
    const tab = lists.named(write.sheet)
    const change = changeOf(write.was, write.now)
    const at = write.layer === 'cells' ? parseCellId(write.key) : null
    if (!tab || !change || (at && inPivot(write.sheet, at.row, at.col))) continue
    const key = JSON.stringify([tab.id, write.layer, change])
    const group = groups.get(key)
    if (group) group.places.push(write)
    else groups.set(key, { tab, change, places: [write] })
  }
  return [...groups.values()].map(({ tab, change, places }) => {
    const edit = { op: 'format' as const, sheet: tab.id, ranges: rangesOf(places, tab) }
    const { set, unset } = change
    return unset.length ? { ...edit, set, unset } : { ...edit, set }
  })
}

function rangesOf(places: readonly FormatWrite[], tab: Tab): Ranges {
  const lines = (line: Tab['rows']) =>
    toRuns(
      places
        .map(({ key }) => Number(key))
        .sort((a, b) => a - b)
        .flatMap((at) => line.at(at) ?? []),
    )
  if (places[0]?.layer === 'cols') return [[null, lines(tab.cols)]]
  if (places[0]?.layer === 'rows') return [[lines(tab.rows), null]]
  const columns = new Map<number, number[]>()
  for (const { key } of places) {
    const at = parseCellId(key)
    if (!at) continue
    const rows = columns.get(at.col)
    if (rows) rows.push(at.row)
    else columns.set(at.col, [at.row])
  }
  const blocks = new Map<string, { rows: Run[]; cols: string[] }>()
  for (const [col, held] of [...columns].sort(([a], [b]) => a - b)) {
    const colId = tab.cols.at(col)
    const rows = toRuns(held.sort((a, b) => a - b).flatMap((row) => tab.rows.at(row) ?? []))
    const block = blocks.get(JSON.stringify(rows))
    if (colId && block) block.cols.push(colId)
    else if (colId) blocks.set(JSON.stringify(rows), { rows, cols: [colId] })
  }
  return [...blocks.values()].map(({ rows, cols }) => [rows, toRuns(cols)])
}
