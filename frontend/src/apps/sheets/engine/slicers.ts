import { deepClone } from '../utils/deep-clone.js'
import { newItemNumber } from './item-id.js'
import type { IndexMap } from './types.js'

export interface Slicer {
  id: number
  col: number
  x: number
  y: number
}

export type SlicersSnapshot = Record<string, Slicer[]>

export type SlicerEngine = ReturnType<typeof createSlicerEngine>

export function createSlicerEngine() {
  const store: SlicersSnapshot = {}
  function _ensure(s: string): Slicer[] {
    return store[s] || (store[s] = [])
  }

  function list(sheet = 'Sheet1') {
    return store[sheet] || []
  }
  function get(id: number, sheet = 'Sheet1') {
    return store[sheet]?.find((s) => s.id === id) || null
  }

  function add(col: number, x = 0, y = 0, sheet = 'Sheet1') {
    const s = _ensure(sheet)
    const existing = s.find((sl) => sl.col === col)
    if (existing) return existing.id
    const id = newItemNumber()
    s.push({ id, col, x, y })
    return id
  }

  function remove(id: number, sheet = 'Sheet1') {
    if (store[sheet]) store[sheet] = store[sheet].filter((sl) => sl.id !== id)
  }

  function move(id: number, x: number, y: number, sheet = 'Sheet1') {
    const sl = store[sheet]?.find((s) => s.id === id)
    if (sl) {
      sl.x = x
      sl.y = y
    }
  }

  function setCol(id: number, col: number, sheet = 'Sheet1') {
    const s = store[sheet]
    if (!s || s.some((sl) => sl.col === col && sl.id !== id)) return
    const sl = s.find((x) => x.id === id)
    if (sl) sl.col = col
  }

  function insertCol(atCol: number, sheet = 'Sheet1') {
    for (const sl of store[sheet] || []) if (sl.col >= atCol) sl.col += 1
  }
  function deleteCol(atCol: number, sheet = 'Sheet1') {
    if (!store[sheet]) return
    store[sheet] = store[sheet].filter((sl) => sl.col !== atCol)
    for (const sl of store[sheet]) if (sl.col > atCol) sl.col -= 1
  }

  function remapCols(mapCol: IndexMap, sheet = 'Sheet1') {
    if (!store[sheet]) return
    store[sheet] = store[sheet]
      .map((sl) => ({ ...sl, col: mapCol(sl.col) }))
      .filter((sl): sl is Slicer => sl.col != null && sl.col >= 0)
  }

  function renameSheet(oldName: string, newName: string) {
    if (store[oldName] && !store[newName]) {
      store[newName] = store[oldName]
      delete store[oldName]
    }
  }
  function duplicateSheet(src: string, dst: string) {
    if (store[src] && !store[dst])
      store[dst] = deepClone(store[src]).map((sl) => ({ ...sl, id: newItemNumber() }))
  }
  function deleteSheet(name: string) {
    delete store[name]
  }

  function snapshot() {
    return deepClone(store)
  }
  function restore(snap: SlicersSnapshot | null | undefined) {
    for (const k of Object.keys(store)) delete store[k]
    for (const [k, v] of Object.entries(snap || {})) store[k] = deepClone(v)
  }

  return {
    list,
    get,
    add,
    remove,
    move,
    setCol,
    insertCol,
    deleteCol,
    remapCols,
    renameSheet,
    duplicateSheet,
    deleteSheet,
    snapshot,
    restore,
  }
}
