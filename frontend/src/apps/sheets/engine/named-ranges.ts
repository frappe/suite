import { deepClone } from '../utils/deep-clone.js'
import { movedRange, type CellMove } from './move-refs.js'
import { remapRangeString } from './ref-remap.js'
import type { IndexMap } from './types.js'

export interface NamedRange {
  name: string
  sheet: string
  range: string
}

export type NamedRangeResult = { name: string } | { error: string }

export interface NamedRangesSnapshot {
  entries: Record<string, NamedRange>
}

export type NamedRanges = ReturnType<typeof createNamedRanges>

const _RESERVED = new Set(['TRUE', 'FALSE', 'NULL'])

const _CELL_RE = /^[A-Z]+\d+$/
const _NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/
const _MAX_NAME = 128

export function definedNameFormula({ sheet, range }: Pick<NamedRange, 'sheet' | 'range'>) {
  const quoted = `'${String(sheet).replace(/'/g, "''")}'`
  const abs = String(range)
    .split(':')
    .map((ref) =>
      ref
        .trim()
        .toUpperCase()
        .replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2'),
    )
    .join(':')
  return `${quoted}!${abs}`
}

export type DefinedNameChange =
  | { type: 'setDefinedName'; payload: { name: string; formula: string } }
  | { type: 'deleteDefinedName'; payload: { name: string } }

export function definedNameChanges(
  sent: ReadonlyMap<string, string>,
  entries: NamedRange[],
  sheets: readonly string[],
) {
  const have = new Set(sheets.map((s) => s.toLowerCase()))
  const live = (e: NamedRange) => !e.range.includes('#REF!') && have.has(e.sheet.toLowerCase())
  const want = new Map(entries.map((e) => [e.name, live(e) ? definedNameFormula(e) : '']))
  const changes: DefinedNameChange[] = []
  for (const name of sent.keys())
    if (!want.has(name)) changes.push({ type: 'deleteDefinedName', payload: { name } })
  for (const [name, formula] of want) {
    if (sent.get(name) === formula) continue
    if (formula) changes.push({ type: 'setDefinedName', payload: { name, formula } })
    else changes.push({ type: 'deleteDefinedName', payload: { name } })
  }
  return { sent: want, changes }
}

/**
 * @param opts.isBuiltinFunction Optional hook to detect collisions with
 *   built-in formula functions (so names like "SUM" or "VLOOKUP" can't be
 *   defined).
 */
export function createNamedRanges({
  isBuiltinFunction,
}: { isBuiltinFunction?: (name: string) => boolean } = {}) {
  let _store: Record<string, NamedRange> = {}
  let _onChange: (() => void) | null = null

  function setOnChange(cb: (() => void) | null) {
    _onChange = cb
  }
  function _notify() {
    _onChange?.()
  }

  function _validateName(name: unknown) {
    const trimmed = String(name || '').trim()
    if (!trimmed) return 'Name is required'
    if (!_NAME_RE.test(trimmed))
      return 'Name must start with a letter or "_" and use only letters, digits and "_"'
    if (trimmed.length > _MAX_NAME) return `Name must be at most ${_MAX_NAME} characters`
    const up = trimmed.toUpperCase()
    if (_RESERVED.has(up)) return `"${trimmed}" is a reserved word`
    if (_CELL_RE.test(up)) return `"${trimmed}" looks like a cell reference`
    if (isBuiltinFunction?.(up)) return `"${trimmed}" conflicts with a built-in function`
    return null
  }

  function _validateRange(range: unknown) {
    const r = String(range || '').trim()
    if (!r) return 'Range is required'
    const ok = /^[A-Z]+\d+(:[A-Z]+\d+)?$/i.test(r)
    if (!ok) return 'Range must look like "A1" or "A1:B5"'
    return null
  }

  function _key(name: unknown) {
    return String(name || '')
      .trim()
      .toUpperCase()
  }

  function add({ name, sheet, range }: Partial<NamedRange> = {}): NamedRangeResult {
    const nameErr = _validateName(name)
    if (nameErr) return { error: nameErr }
    const rangeErr = _validateRange(range)
    if (rangeErr) return { error: rangeErr }
    if (typeof name !== 'string' || typeof range !== 'string')
      throw new Error('Named range validation did not produce text')
    const n = name,
      rg = range
    const k = _key(n)
    if (_store[k]) return { error: `"${n}" already exists` }
    _store[k] = { name: n.trim(), sheet: sheet || '', range: rg.trim().toUpperCase() }
    _notify()
    return { name: n.trim() }
  }

  function update(oldName: string, patch: Partial<NamedRange> = {}): NamedRangeResult {
    const k = _key(oldName)
    const cur = _store[k]
    if (!cur) return { error: `"${oldName}" not found` }
    const next = { ...cur, ...patch }
    if (patch.name !== undefined && _key(patch.name) !== k) {
      const nameErr = _validateName(patch.name)
      if (nameErr) return { error: nameErr }
      const newKey = _key(patch.name)
      if (_store[newKey]) return { error: `"${patch.name}" already exists` }
      delete _store[k]
      _store[newKey] = { ...next, name: patch.name.trim() }
    } else {
      if (patch.range !== undefined) {
        const re = _validateRange(patch.range)
        if (re) return { error: re }
        next.range = patch.range.trim().toUpperCase()
      }
      _store[k] = next
    }
    _notify()
    return { name: (patch.name ?? cur.name).trim() }
  }

  function remove(name: string) {
    const k = _key(name)
    if (!_store[k]) return
    delete _store[k]
    _notify()
  }

  function get(name: string) {
    return _store[_key(name)]
  }
  function list() {
    return Object.values(_store)
  }

  function has(name: string) {
    return !!_store[_key(name)]
  }

  function resolve(name: string) {
    const entry = _store[_key(name)]
    if (!entry) return null
    const range = entry.range
    const [start = '', end = ''] = range.includes(':') ? range.split(':') : [range, range]
    return { sheet: entry.sheet, start, end }
  }

  function renameSheet(oldName: string, newName: string) {
    if (!oldName || !newName || oldName === newName) return
    let changed = false
    for (const [k, e] of Object.entries(_store)) {
      if (e.sheet === oldName) {
        _store[k] = { ...e, sheet: newName }
        changed = true
      }
    }
    if (changed) _notify()
  }

  function deleteSheet(name: string) {
    const lc = String(name || '').toLowerCase()
    let changed = false
    for (const [k, e] of Object.entries(_store)) {
      if (String(e.sheet || '').toLowerCase() !== lc || e.range === '#REF!') continue
      _store[k] = { ...e, range: '#REF!' }
      changed = true
    }
    if (changed) _notify()
  }

  function dropSheet(name: string) {
    const lc = String(name || '').toLowerCase()
    const gone = Object.entries(_store).filter(
      ([, e]) => String(e.sheet || '').toLowerCase() === lc,
    )
    for (const [k] of gone) delete _store[k]
    if (gone.length) _notify()
  }

  function _remap(sheet: string, mapCol: IndexMap | null, mapRow: IndexMap | null) {
    const lc = String(sheet || '').toLowerCase()
    let changed = false
    for (const [k, e] of Object.entries(_store)) {
      if (String(e.sheet || '').toLowerCase() !== lc) continue
      const next = remapRangeString(e.range, { opSheet: e.sheet, mapCol, mapRow })
      if (next !== e.range) {
        _store[k] = { ...e, range: next }
        changed = true
      }
    }
    if (changed) _notify()
  }
  function remapCols(mapCol: IndexMap, sheet: string) {
    _remap(sheet, mapCol, null)
  }
  function followMove(move: CellMove) {
    let changed = false
    for (const [k, e] of Object.entries(_store)) {
      const next = movedRange(e.sheet, e.range, move)
      if (!next) continue
      _store[k] = { ...e, ...next }
      changed = true
    }
    if (changed) _notify()
  }
  function remapRows(mapRow: IndexMap, sheet: string) {
    _remap(sheet, null, mapRow)
  }

  function snapshot(): NamedRangesSnapshot {
    return { entries: deepClone(_store) }
  }
  function restore(data: Partial<NamedRangesSnapshot> | null | undefined) {
    _store = {}
    if (data?.entries) {
      for (const [k, v] of Object.entries(data.entries)) _store[_key(v.name || k)] = { ...v }
    }
    _notify()
  }

  return {
    add,
    update,
    remove,
    get,
    has,
    list,
    resolve,
    remapCols,
    remapRows,
    followMove,
    renameSheet,
    deleteSheet,
    dropSheet,
    snapshot,
    restore,
    setOnChange,
  }
}
