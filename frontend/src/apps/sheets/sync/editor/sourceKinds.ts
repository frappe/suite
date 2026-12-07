import type { ChartConfig, ChartPosition } from '../../engine/charts'
import type { PivotConfig } from '../../engine/pivot'
import { parseA1Range } from '../../engine/ref-remap'
import type { Rect } from '../../engine/types'
import type { Lists, Tab } from '../lists'
import type { ObjectValue } from '../steps'
import { TabObjects, type ObjectKind, type Placed } from './objectKind'
import { idsOf, pointOf, readSource, sourceFormula, tabNamed } from './places'
import { isDefined, isRecord, plain, stored } from './values'

const charts: ObjectKind = {
  read({ charts: store }, into) {
    const { lists } = into
    for (const chart of Object.values(store?.snapshot().charts ?? {})) {
      const { id, position, encoding, sourceSheet, sourceRange, ...rest } = chart
      const tab = tabNamed(lists, position?.sheet)
      if (!tab) continue
      const { sheet: _sheet, ...box } = position ?? {}
      const source = tabNamed(lists, sourceSheet)
      const first = parseA1Range(sourceRange)?.c0 ?? 0
      const colOf = (at: number) => source?.cols.at(first + at)
      const [x, y] = [colOf(encoding?.x ?? 0), encoding?.y.map(colOf).filter(isDefined) ?? []]
      const value: ObjectValue = {
        ...plain(rest),
        ...sourceValue(source, sourceSheet, sourceRange),
        position: plain(box),
      }
      if (encoding) value.encoding = x ? { x, y } : plain(encoding)
      into.put(id, tab, 'chart', value)
    }
  },
  write({ charts: store }, from) {
    if (!store) return
    const held = Object.values(store.snapshot().charts)
    const next = held.filter(({ position }) => from.isKept(position?.sheet))
    for (const state of from.states)
      for (const [id, value] of new TabObjects(state).of('chart'))
        next.push(chartOf(id, value, state.tab, from.lists))
    store.restore({ charts: Object.fromEntries(next.map((chart) => [chart.id, chart])) })
  },
}

function chartOf(id: string, value: ObjectValue, tab: Tab, lists: Lists): ChartConfig {
  const { formula: _formula, encoding, position, ...rest } = value
  const source = sourceOf(value, tab)
  const box = stored<Omit<ChartPosition, 'sheet'>>(position ?? {})
  const chart = {
    ...stored<ChartConfig>(rest),
    ...source,
    id,
    position: { ...box, sheet: tab.name },
  }
  if (!isRecord(encoding)) return chart
  const cols = lists.named(source.sourceSheet)?.cols
  const first = parseA1Range(source.sourceRange)?.c0 ?? 0
  const at = (col: unknown) => {
    if (typeof col === 'number') return col
    const pos = typeof col === 'string' ? (cols?.pos(col) ?? -1) : -1
    return pos < first ? null : pos - first
  }
  const y = Array.isArray(encoding.y) ? encoding.y.map(at).filter(isDefined) : []
  return { ...chart, encoding: { x: at(encoding.x) ?? 0, y } }
}

const pivots: ObjectKind = {
  read({ pivot: store }, into) {
    for (const pivot of store?.list() ?? []) {
      const { id, outputSheet, anchorRow, anchorCol, _extent, sourceSheet, sourceRange, ...rest } =
        pivot
      const tab = tabNamed(into.lists, outputSheet)
      const range = tab && idsOf(tab, pointOf(anchorRow ?? 0, anchorCol ?? 0))
      if (!tab || !range) continue
      const source = sourceValue(tabNamed(into.lists, sourceSheet), sourceSheet, sourceRange)
      into.put(id, tab, 'pivot', { range, ...plain(rest), ...source })
    }
  },
  write({ pivot: store }, from) {
    if (!store) return
    const held = store.list()
    const next = held.filter(({ outputSheet }) => from.isKept(outputSheet))
    for (const state of from.states)
      for (const placed of new TabObjects(state).placed('pivot'))
        next.push(pivotOf(placed, state.tab))
    store.restore({ pivots: Object.fromEntries(next.map((pivot) => [pivot.id, pivot])) })
    for (const was of held) {
      const now = next.find(({ id }) => id === was.id)
      store.setExtent(was.id, now && was._extent ? movedWith(was._extent, was, now) : null)
    }
  },
}

function pivotOf({ id, rect, value }: Placed, tab: Tab): PivotConfig {
  const { formula: _formula, ...rest } = value
  const place = { outputSheet: tab.name, anchorRow: rect.r0, anchorCol: rect.c0 }
  return { ...stored<PivotConfig>(rest), ...sourceOf(value, tab), ...place, id }
}

function movedWith({ r0, c0, r1, c1 }: Rect, was: PivotConfig, now: PivotConfig): Rect {
  const down = (now.anchorRow ?? 0) - (was.anchorRow ?? 0)
  const right = (now.anchorCol ?? 0) - (was.anchorCol ?? 0)
  return { r0: r0 + down, c0: c0 + right, r1: r1 + down, c1: c1 + right }
}

function sourceValue(tab: Tab | undefined, sheet = '', range = ''): ObjectValue {
  return tab && parseA1Range(range)
    ? { formula: sourceFormula({ sheet: tab.name, range }) }
    : { sourceSheet: sheet, sourceRange: range }
}

function sourceOf({ formula, sourceSheet, sourceRange }: ObjectValue, home: Tab) {
  const source = readSource(formula, home.name)
  if (source) return { sourceSheet: source.sheet, sourceRange: source.range }
  return {
    sourceSheet: typeof sourceSheet === 'string' ? sourceSheet : home.name,
    sourceRange: typeof sourceRange === 'string' ? sourceRange : '#REF!',
  }
}

export const SOURCE_KINDS: readonly ObjectKind[] = [charts, pivots]
