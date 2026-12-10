import { deepClone } from '../utils/deep-clone.js'
import { newItemId } from './item-id.js'
import { movedRange, type CellMove } from './move-refs.js'
import { parseA1Range, remapRangeString } from './ref-remap.js'
import type { IndexMap } from './types.js'

export type ChartType = 'line' | 'bar' | 'pie' | 'area' | 'scatter'

export interface ChartEncoding {
  x: number
  y: number[]
}

export interface ChartPosition {
  sheet: string
  x: number
  y: number
  width: number
  height: number
}

export interface ChartOptions {
  stacked?: boolean
  smooth?: boolean
  showLegend?: boolean
  dataLabels?: boolean
  gridLines?: boolean
  aggregate?: string
  colorScheme?: string[]
}

export interface ChartSpec {
  sourceSheet?: string
  sourceRange?: string | undefined
  chartType?: string
  title?: string
  hasHeader?: boolean
  encoding?: ChartEncoding
  position?: ChartPosition
  options?: ChartOptions
}

export interface ChartConfig extends ChartSpec {
  id: string
}

export interface ChartSnapshot {
  charts: Record<string, ChartConfig>
  nextId?: number
}

export type ChartEngine = ReturnType<typeof createChartEngine>

export function createChartEngine() {
  let _charts: Record<string, ChartConfig> = {}
  let _onChange: (() => void) | null = null

  function _newId() {
    return `chart_${newItemId()}`
  }
  function _notify() {
    _onChange?.()
  }

  function setOnChange(cb: (() => void) | null) {
    _onChange = cb
  }

  function add(config: ChartSpec & { id?: string }) {
    const id = config.id || _newId()
    _charts[id] = { ...config, id }
    _notify()
    return id
  }

  function update(id: string, patch: Partial<ChartConfig>) {
    if (!_charts[id]) return
    _charts[id] = { ..._charts[id], ...patch, id }
    _notify()
  }

  function remove(id: string) {
    if (id in _charts) {
      delete _charts[id]
      _notify()
    }
  }

  function get(id: string) {
    return _charts[id]
  }
  function list() {
    return Object.values(_charts)
  }

  function listForSheet(sheetName: string) {
    return Object.values(_charts).filter((c) => c.position?.sheet === sheetName)
  }

  function affectsChart(sheetName: string) {
    return Object.values(_charts).some((c) => c.sourceSheet === sheetName)
  }

  function snapshot(): ChartSnapshot {
    return { charts: deepClone(_charts) }
  }

  function restore(data: ChartSnapshot | null | undefined) {
    if (!data) return
    _charts = deepClone(data.charts || {})
    _notify()
  }

  function _remap(sheet: string, mapCol: IndexMap | null, mapRow: IndexMap | null) {
    const lc = String(sheet || '').toLowerCase()
    let changed = false
    for (const ch of Object.values(_charts)) {
      if (String(ch.sourceSheet || '').toLowerCase() !== lc) continue
      const before = parseA1Range(ch.sourceRange)
      const nextRange = remapRangeString(ch.sourceRange, {
        opSheet: ch.sourceSheet,
        mapCol,
        mapRow,
      })
      ch.sourceRange = nextRange
      changed = true
      if (mapCol && before && nextRange !== '#REF!' && ch.encoding) {
        const after = parseA1Range(nextRange)
        if (!after) throw new Error('Remapped chart range is invalid')
        const local = (li: number) => {
          const g = mapCol(before.c0 + li)
          return g == null || g < 0 ? null : g - after.c0
        }
        if (typeof ch.encoding.x === 'number') {
          const nx = local(ch.encoding.x)
          ch.encoding.x = nx == null ? 0 : nx
        }
        if (Array.isArray(ch.encoding.y))
          ch.encoding.y = ch.encoding.y.map(local).filter((v): v is number => v != null && v >= 0)
      }
    }
    if (changed) _notify()
  }
  function remapCols(mapCol: IndexMap, sheet: string) {
    _remap(sheet, mapCol, null)
  }
  function followMove(move: CellMove) {
    let changed = false
    for (const ch of Object.values(_charts)) {
      const next = movedRange(ch.sourceSheet ?? '', ch.sourceRange ?? '', move)
      if (!next) continue
      ch.sourceSheet = next.sheet
      ch.sourceRange = next.range
      changed = true
    }
    if (changed) _notify()
  }
  function remapRows(mapRow: IndexMap, sheet: string) {
    _remap(sheet, null, mapRow)
  }

  function renameSheet(oldName: string, newName: string) {
    let changed = false
    for (const ch of Object.values(_charts)) {
      if (ch.sourceSheet === oldName) {
        ch.sourceSheet = newName
        changed = true
      }
      if (ch.position?.sheet === oldName) {
        ch.position = { ...ch.position, sheet: newName }
        changed = true
      }
    }
    if (changed) _notify()
  }

  function duplicateSheet(srcName: string, newName: string) {
    const onSheet = Object.values(_charts).filter((ch) => ch.position?.sheet === srcName)
    for (const ch of onSheet) {
      const id = _newId()
      const copy = deepClone(ch)
      if (!copy.position) throw new Error('Chart position is missing')
      _charts[id] = {
        ...copy,
        id,
        position: { ...copy.position, sheet: newName },
      }
      if (copy.sourceSheet === srcName) _charts[id].sourceSheet = newName
    }
    if (onSheet.length) _notify()
  }

  function deleteSheet(name: string) {
    const gone = Object.values(_charts).filter((ch) => ch.position?.sheet === name)
    for (const ch of gone) delete _charts[ch.id]
    if (gone.length) _notify()
  }

  return {
    add,
    update,
    remove,
    get,
    list,
    listForSheet,
    affectsChart,
    remapCols,
    remapRows,
    followMove,
    renameSheet,
    duplicateSheet,
    deleteSheet,
    snapshot,
    restore,
    setOnChange,
  }
}

export const DEFAULT_CHART_SIZE = { width: 480, height: 320 }

export function chartBox(p: Partial<ChartPosition> = {}) {
  return {
    x: p.x || 0,
    y: p.y || 0,
    width: p.width || DEFAULT_CHART_SIZE.width,
    height: p.height || DEFAULT_CHART_SIZE.height,
  }
}

export const CHART_TYPES: ChartType[] = ['line', 'bar', 'pie', 'area', 'scatter']

export const CHART_AGGREGATIONS = [
  { value: 'none', label: 'None (plot each row)' },
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Average' },
  { value: 'count', label: 'Count' },
  { value: 'min', label: 'Min' },
  { value: 'max', label: 'Max' },
]

export const ESPRESSO_PALETTE = [
  '#0E7490',
  '#A5F0FA',
  '#0891B2',
  '#67E8F9',
  '#155E75',
  '#22D3EE',
  '#0C4A6E',
  '#7DD3FC',
]

export const CHART_PALETTES = [
  { name: 'Espresso', colors: ESPRESSO_PALETTE },
  {
    name: 'Ocean',
    colors: [
      '#1E3A8A',
      '#3B82F6',
      '#0891B2',
      '#60A5FA',
      '#1E40AF',
      '#38BDF8',
      '#1D4ED8',
      '#93C5FD',
    ],
  },
  {
    name: 'Forest',
    colors: [
      '#166534',
      '#22C55E',
      '#65A30D',
      '#4ADE80',
      '#15803D',
      '#84CC16',
      '#14532D',
      '#BEF264',
    ],
  },
  {
    name: 'Sunset',
    colors: [
      '#B45309',
      '#F59E0B',
      '#DC2626',
      '#FB923C',
      '#92400E',
      '#FBBF24',
      '#7C2D12',
      '#FDBA74',
    ],
  },
  {
    name: 'Berry',
    colors: [
      '#9D174D',
      '#EC4899',
      '#7C3AED',
      '#F472B6',
      '#BE185D',
      '#A78BFA',
      '#831843',
      '#C4B5FD',
    ],
  },
  {
    name: 'Slate',
    colors: [
      '#334155',
      '#64748B',
      '#94A3B8',
      '#475569',
      '#1E293B',
      '#CBD5E1',
      '#0F172A',
      '#E2E8F0',
    ],
  },
]
