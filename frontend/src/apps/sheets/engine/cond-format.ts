import { parseCellId } from '../utils/cells.js'
import { deepClone } from '../utils/deep-clone.js'
import { displayNumber } from '../utils/format-number.js'
import { newItemNumber } from './item-id.js'
import { movedRect, type CellMove } from './move-refs.js'
import { remapRect } from './ref-remap.js'
import type { IndexMap, Rect } from './types.js'

export interface CfCondition {
  type: string
  value?: string
  value2?: string
}

export interface CfScale {
  variant?: '2color' | '3color' | string
  minColor?: string
  midColor?: string
  maxColor?: string
  midPercent?: number
}

export interface CfBar {
  color?: string
  negativeColor?: string
  axis?: 'auto' | 'cell'
}

export interface CfIcons {
  set?: 'arrows3' | 'circles3' | 'traffic3' | string
  thresholds?: [number, number]
}

export interface CfRule {
  id: number
  range: Rect
  kind?: 'color-scale' | 'data-bar' | 'icon-set'
  condition?: CfCondition
  format?: CfOverride
  scale?: CfScale
  bar?: CfBar
  icons?: CfIcons
}

export interface CfDataBar {
  value: number
  color: string
  negativeColor?: string
  negative?: boolean
}

export interface CfIcon {
  shape: string
  color: string
}

export interface CfOverride {
  [field: string]: unknown
  backgroundColor?: string
  color?: string
  dataBar?: CfDataBar
  icon?: CfIcon
}

export type CfSnapshot = Record<string, CfRule[]>

export type CellValueGetter = (id: string) => unknown

export type CondFormatEngine = ReturnType<typeof createCondFormatEngine>

interface RangeStats {
  min: number
  max: number
  count: number
}

type Bucket = 'low' | 'mid' | 'high'

export interface CondFormatOptions {
  readStats?(sheet: string, range: Rect): Promise<RangeStats> | null
  onStats?(): void
}

const NO_STATS: RangeStats = { min: 0, max: 0, count: 0 }

export function createCondFormatEngine({ readStats, onStats }: CondFormatOptions = {}) {
  const store: CfSnapshot = {}

  function ensure(sheet: string): CfRule[] {
    if (!store[sheet]) store[sheet] = []
    return store[sheet]
  }

  function getRules(sheet = 'Sheet1') {
    return store[sheet] || []
  }

  function addRule(rule: Omit<CfRule, 'id'>, sheet = 'Sheet1') {
    const rules = ensure(sheet)
    const r = { ...rule, id: newItemNumber() }
    rules.push(r)
    return r.id
  }

  function updateRule(id: number, patch: Partial<CfRule>, sheet = 'Sheet1') {
    const rules = store[sheet]
    if (!rules) return
    const idx = rules.findIndex((r) => r.id === id)
    const current = rules[idx]
    if (!current) return
    rules[idx] = { ...current, ...patch }
    const { r0, c0, r1, c1 } = current.range
    const next = rules[idx].range
    if (next.r0 !== r0 || next.c0 !== c0 || next.r1 !== r1 || next.c1 !== c1) _invalidateStats()
  }

  function removeRule(id: number, sheet = 'Sheet1') {
    if (!store[sheet]) return
    store[sheet] = store[sheet].filter((r) => r.id !== id)
  }

  function _testCondition(
    cond: CfCondition,
    rawVal: unknown,
    getCellValue: CellValueGetter | null | undefined,
  ) {
    if (cond.type === 'empty') return rawVal === '' || rawVal == null
    if (cond.type === 'notempty') return rawVal !== '' && rawVal != null
    if (cond.type === 'formula') {
      try {
        return cond.value !== undefined && !!getCellValue?.(cond.value)
      } catch {
        return false
      }
    }
    const s = String(rawVal ?? '')
    if (cond.type === 'contains') return s.toLowerCase().includes(String(cond.value).toLowerCase())
    if (cond.type === 'notcontains')
      return !s.toLowerCase().includes(String(cond.value).toLowerCase())
    const n = displayNumber(rawVal)
    const v = displayNumber(cond.value)
    if (isNaN(n) || isNaN(v)) return false
    if (cond.type === 'gt') return n > v
    if (cond.type === 'lt') return n < v
    if (cond.type === 'gte') return n >= v
    if (cond.type === 'lte') return n <= v
    if (cond.type === 'eq') return n === v
    if (cond.type === 'neq') return n !== v
    if (cond.type === 'between') return n >= v && n <= displayNumber(cond.value2)
    return false
  }

  const _stats = new Map<string, { stats: RangeStats; generation: number }>()
  const _reads = new Map<string, Promise<void>>()
  let _generation = 0

  function _invalidateStats() {
    _generation++
  }

  const _statsKey = (rule: CfRule, sheet: string) => `${sheet}|${rule.id}`

  async function _readStats(rule: CfRule, sheet: string) {
    const key = _statsKey(rule, sheet)
    const generation = _generation
    if (_reads.has(key) || _stats.get(key)?.generation === generation) return
    const read = readStats?.(sheet, rule.range)
    if (!read) return
    const done = read.then(
      (stats) => {
        _reads.delete(key)
        _stats.set(key, { stats, generation })
        onStats?.()
      },
      () => {
        _reads.delete(key)
      },
    )
    _reads.set(key, done)
    await done
  }

  function _rangeStats(rule: CfRule, sheet: string): RangeStats {
    void _readStats(rule, sheet)
    return _stats.get(_statsKey(rule, sheet))?.stats ?? NO_STATS
  }

  async function loadStats(sheet: string) {
    const ranged = getRules(sheet).filter((rule) => rule.kind)
    await Promise.all(ranged.map((rule) => _reads.get(_statsKey(rule, sheet))))
    await Promise.all(ranged.map((rule) => _readStats(rule, sheet)))
  }

  function _formatForColorScale(
    rule: CfRule,
    rawVal: unknown,
    stats: RangeStats,
  ): CfOverride | null {
    const n = displayNumber(rawVal)
    if (isNaN(n) || stats.count === 0 || stats.max === stats.min) {
      return null
    }
    const t = (n - stats.min) / (stats.max - stats.min)
    const s: CfScale = rule.scale || {}
    if (s.variant === '3color') {
      const mid = s.midPercent ?? 0.5
      const lo = s.minColor || '#ffffff'
      const md = s.midColor || '#ffeb3b'
      const hi = s.maxColor || '#4caf50'
      const c =
        t <= mid
          ? _interp(lo, md, mid === 0 ? 0 : t / mid)
          : _interp(md, hi, mid === 1 ? 1 : (t - mid) / (1 - mid))
      return { backgroundColor: c }
    }
    const lo = s.minColor || '#ffffff'
    const hi = s.maxColor || '#0E7490'
    return { backgroundColor: _interp(lo, hi, t) }
  }

  function _formatForDataBar(rule: CfRule, rawVal: unknown, stats: RangeStats): CfOverride | null {
    const n = displayNumber(rawVal)
    if (isNaN(n) || stats.count === 0) return null
    const span = stats.max - stats.min
    if (span === 0) return { dataBar: { value: 1, color: rule.bar?.color || '#0E7490' } }
    const t = Math.max(0, Math.min(1, (n - stats.min) / span))
    return {
      dataBar: {
        value: t,
        color: rule.bar?.color || '#0E7490',
        negativeColor: rule.bar?.negativeColor || '#dc2626',
        negative: n < 0,
      },
    }
  }

  function _formatForIconSet(rule: CfRule, rawVal: unknown, stats: RangeStats): CfOverride | null {
    const n = displayNumber(rawVal)
    if (isNaN(n) || stats.count === 0) return null
    const t = stats.max === stats.min ? 0.5 : (n - stats.min) / (stats.max - stats.min)
    const [lo, hi] = rule.icons?.thresholds || [0.33, 0.66]
    const bucket = t < lo ? 'low' : t < hi ? 'mid' : 'high'
    const set = rule.icons?.set || 'arrows3'
    return { icon: _iconForBucket(set, bucket) }
  }

  function _iconForBucket(set: string, bucket: Bucket): CfIcon {
    if (set === 'arrows3') {
      if (bucket === 'low') return { shape: 'arrow-down', color: '#dc2626' }
      if (bucket === 'mid') return { shape: 'arrow-right', color: '#737373' }
      return { shape: 'arrow-up', color: '#16a34a' }
    }
    if (set === 'traffic3') {
      if (bucket === 'low') return { shape: 'circle', color: '#dc2626' }
      if (bucket === 'mid') return { shape: 'circle', color: '#f59e0b' }
      return { shape: 'circle', color: '#16a34a' }
    }
    if (bucket === 'low') return { shape: 'circle-empty', color: '#737373' }
    if (bucket === 'mid') return { shape: 'circle-half', color: '#737373' }
    return { shape: 'circle-full', color: '#737373' }
  }

  function getFormatOverride(
    id: string,
    rawVal: unknown,
    sheet = 'Sheet1',
    getCellValue: CellValueGetter | null = null,
  ): CfOverride | null {
    const p = parseCellId(id)
    if (!p) return null
    const rules = store[sheet] || []
    let out: CfOverride | null = null
    for (const rule of rules) {
      const { r0, c0, r1, c1 } = rule.range
      if (p.row < r0 || p.row > r1 || p.col < c0 || p.col > c1) continue

      let contribution: CfOverride | null | undefined = null
      if (rule.kind === 'color-scale') {
        contribution = _formatForColorScale(rule, rawVal, _rangeStats(rule, sheet))
      } else if (rule.kind === 'data-bar') {
        contribution = _formatForDataBar(rule, rawVal, _rangeStats(rule, sheet))
      } else if (rule.kind === 'icon-set') {
        contribution = _formatForIconSet(rule, rawVal, _rangeStats(rule, sheet))
      } else {
        const condition = rule.condition
        if (!condition) throw new Error('Conditional format rule has no condition')
        if (_testCondition(condition, rawVal, getCellValue)) contribution = rule.format
      }
      if (!contribution) continue
      if (!out) out = { ...contribution }
      else {
        for (const k of Object.keys(contribution)) if (out[k] == null) out[k] = contribution[k]
      }
    }
    return out
  }

  function addRulesForRange(srcRect: Rect, destRect: Rect, sheet = 'Sheet1') {
    const rules = store[sheet] || []
    const overlapping = rules.filter(
      ({ range: { r0, c0, r1, c1 } }) =>
        r0 <= srcRect.r1 && r1 >= srcRect.r0 && c0 <= srcRect.c1 && c1 >= srcRect.c0,
    )
    for (const rule of overlapping) {
      const clone: Omit<CfRule, 'id'> & { id?: number } = deepClone(rule)
      clone.range = { ...destRect }
      delete clone.id
      addRule(clone, sheet)
    }
  }

  function moveRules(move: CellMove, destRect: Rect) {
    const { sheet: from, rect } = move.from
    const rules = store[from]
    if (!rules) return
    const placed = rules.map((rule) => ({ rule, range: movedRect(rule.range, move) }))
    const parts = placed.flatMap(({ rule, range }) =>
      !range &&
      rule.range.r0 <= rect.r1 &&
      rule.range.r1 >= rect.r0 &&
      rule.range.c0 <= rect.c1 &&
      rule.range.c1 >= rect.c0
        ? [rule]
        : [],
    )
    if (move.to === from)
      store[from] = placed.map(({ rule, range }) => (range ? { ...rule, range } : rule))
    else {
      store[from] = placed.flatMap(({ rule, range }) => (range ? [] : [rule]))
      for (const { rule, range } of placed)
        if (range) ensure(move.to).push({ ...deepClone(rule), range, id: newItemNumber() })
    }
    for (const rule of parts) {
      const clone: Omit<CfRule, 'id'> & { id?: number } = deepClone(rule)
      clone.range = { ...destRect }
      delete clone.id
      addRule(clone, move.to)
    }
    _invalidateStats()
  }

  function extendRulesToRange(srcRect: Rect, newTotal: Rect, sheet = 'Sheet1') {
    const rules = store[sheet]
    if (!rules) return
    for (const rule of rules) {
      const { r0, c0, r1, c1 } = rule.range
      if (r0 > srcRect.r1 || r1 < srcRect.r0 || c0 > srcRect.c1 || c1 < srcRect.c0) continue
      rule.range = {
        r0: Math.min(r0, newTotal.r0),
        c0: Math.min(c0, newTotal.c0),
        r1: Math.max(r1, newTotal.r1),
        c1: Math.max(c1, newTotal.c1),
      }
    }
    _invalidateStats()
  }

  function _shiftRules(
    sheet: string,
    rowDelta: number,
    colDelta: number,
    pred: (r0: number, c0: number, r1: number, c1: number) => boolean,
  ) {
    const rules = store[sheet]
    if (!rules) return
    for (const rule of rules) {
      const { r0, c0, r1, c1 } = rule.range
      if (!pred(r0, c0, r1, c1)) continue
      rule.range = {
        r0: r0 + rowDelta,
        c0: c0 + colDelta,
        r1: r1 + rowDelta,
        c1: c1 + colDelta,
      }
    }
    _invalidateStats()
  }

  function insertRow(atRow: number, sheet = 'Sheet1') {
    _shiftRules(sheet, 1, 0, (r0) => r0 >= atRow)
  }

  function deleteRow(atRow: number, sheet = 'Sheet1') {
    if (!store[sheet]) return
    store[sheet] = store[sheet].filter((r) => !(r.range.r0 === atRow && r.range.r1 === atRow))
    _shiftRules(sheet, -1, 0, (r0) => r0 > atRow)
  }

  function insertCol(atCol: number, sheet = 'Sheet1') {
    _shiftRules(sheet, 0, 1, (_r0, c0) => c0 >= atCol)
  }

  function deleteCol(atCol: number, sheet = 'Sheet1') {
    if (!store[sheet]) return
    store[sheet] = store[sheet].filter((r) => !(r.range.c0 === atCol && r.range.c1 === atCol))
    _shiftRules(sheet, 0, -1, (_r0, c0) => c0 > atCol)
  }

  function _remap(sheet: string, mapCol: IndexMap | null, mapRow: IndexMap | null) {
    const rules = store[sheet]
    if (!rules) return
    store[sheet] = rules
      .map((rule) => {
        const range = remapRect(rule.range, mapCol, mapRow)
        return range ? { ...rule, range } : null
      })
      .filter((r): r is CfRule => Boolean(r))
    _invalidateStats()
  }
  function remapCols(mapCol: IndexMap, sheet = 'Sheet1') {
    _remap(sheet, mapCol, null)
  }
  function remapRows(mapRow: IndexMap, sheet = 'Sheet1') {
    _remap(sheet, null, mapRow)
  }

  function renameSheet(oldName: string, newName: string) {
    if (!store[oldName] || store[newName] || oldName === newName) return
    store[newName] = store[oldName]
    delete store[oldName]
    _invalidateStats()
  }

  function duplicateSheet(srcName: string, newName: string) {
    if (store[newName]) return
    store[newName] = deepClone(store[srcName] || []).map((rule) => ({
      ...rule,
      id: newItemNumber(),
    }))
  }

  function deleteSheet(name: string) {
    delete store[name]
    _invalidateStats()
  }

  function snapshot() {
    return deepClone(store)
  }

  function restore(snap: CfSnapshot) {
    for (const k of Object.keys(store)) delete store[k]
    for (const [k, v] of Object.entries(snap)) store[k] = v
    _invalidateStats()
  }

  function invalidate() {
    _invalidateStats()
  }

  return {
    getRules,
    addRule,
    updateRule,
    removeRule,
    getFormatOverride,
    loadStats,
    addRulesForRange,
    moveRules,
    extendRulesToRange,
    insertRow,
    deleteRow,
    insertCol,
    deleteCol,
    remapCols,
    remapRows,
    renameSheet,
    duplicateSheet,
    deleteSheet,
    snapshot,
    restore,
    invalidate,
  }
}

interface Rgb {
  r: number
  g: number
  b: number
}

function _interp(loHex: string, hiHex: string, t: number) {
  const lo = _hexToRgb(loHex)
  const hi = _hexToRgb(hiHex)
  return _rgbToHex({
    r: lo.r + (hi.r - lo.r) * t,
    g: lo.g + (hi.g - lo.g) * t,
    b: lo.b + (hi.b - lo.b) * t,
  })
}

function _hexToRgb(hex: string): Rgb {
  const h = String(hex || '').replace(/^#/, '')
  if (h.length === 3) {
    return {
      r: parseInt(h.charAt(0) + h.charAt(0), 16),
      g: parseInt(h.charAt(1) + h.charAt(1), 16),
      b: parseInt(h.charAt(2) + h.charAt(2), 16),
    }
  }
  return {
    r: parseInt(h.slice(0, 2), 16) || 0,
    g: parseInt(h.slice(2, 4), 16) || 0,
    b: parseInt(h.slice(4, 6), 16) || 0,
  }
}

function _rgbToHex({ r, g, b }: Rgb) {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}
