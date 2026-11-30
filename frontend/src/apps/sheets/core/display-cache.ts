import type { ExtendedCellStyle } from '@ironcalc/wasm'

import type { EchoTarget, ViewportResult } from './client.js'
import { MAX_CACHED_CELLS } from './limits.js'

export interface CachedCell {
  display: string
  input?: string
  style?: ExtendedCellStyle
  number?: true
  provisional?: true
}

export interface DisplayCache extends EchoTarget {
  get(sheet: string, row: number, col: number): CachedCell | undefined
  isFresh(sheet: string, row: number, col: number): boolean
  fill(sheet: string, r1: number, c1: number, result: ViewportResult, version: number): boolean
  clear(version: number): void
  readonly version: number
  readonly size: number
}

const key = (sheet: string, row: number, col: number) => `${sheet}:${row}:${col}`

export function createDisplayCache(
  initialVersion = 0,
  { maxEntries = MAX_CACHED_CELLS }: { maxEntries?: number } = {},
): DisplayCache {
  const cells = new Map<string, CachedCell>()
  const pending = new Map<string, number>()
  let version = initialVersion
  let generation = 0
  const filledIn = new Map<string, number>()

  function get(sheet: string, row: number, col: number): CachedCell | undefined {
    return cells.get(key(sheet, row, col))
  }

  function isFresh(sheet: string, row: number, col: number): boolean {
    const k = key(sheet, row, col)
    return pending.has(k) || (cells.has(k) && filledIn.get(k) === generation)
  }

  function fill(
    sheet: string,
    r1: number,
    c1: number,
    result: ViewportResult,
    readVersion: number,
  ): boolean {
    if (readVersion !== version) return false
    const numbers = new Set<string>()
    const n = result.numbers ?? []
    for (let i = 0; i + 1 < n.length; i += 2) numbers.add(`${n[i]}:${n[i + 1]}`)
    result.values.forEach((rowValues, i) => {
      rowValues.forEach((display, j) => {
        const k = key(sheet, r1 + i, c1 + j)
        if (pending.has(k)) return
        const style = result.styles?.[i]?.[j] ?? cells.get(k)?.style
        const input = result.inputs?.[i]?.[j]
        const cell: CachedCell = { display }
        if (input !== undefined) cell.input = input
        if (style) cell.style = style
        if (numbers.has(`${i}:${j}`)) cell.number = true
        cells.set(k, cell)
        filledIn.set(k, generation)
      })
    })
    return true
  }

  function setProvisional(sheet: string, row: number, col: number, display: string): void {
    const k = key(sheet, row, col)
    pending.set(k, (pending.get(k) ?? 0) + 1)
    const style = cells.get(k)?.style
    const cell: CachedCell = { display, input: display, provisional: true }
    if (style) cell.style = style
    cells.set(k, cell)
  }

  function settleProvisional(sheet: string, row: number, col: number, applied: boolean): void {
    const k = key(sheet, row, col)
    const n = pending.get(k)
    if (n === undefined) return
    if (n > 1) {
      pending.set(k, n - 1)
      return
    }
    pending.delete(k)
    const cell = cells.get(k)
    if (!cell) return
    if (!applied) {
      cells.delete(k)
      filledIn.delete(k)
      return
    }
    const settled: CachedCell = { display: cell.display }
    if (cell.input !== undefined) settled.input = cell.input
    if (cell.style) settled.style = cell.style
    if (cell.number) settled.number = true
    cells.set(k, settled)
    filledIn.set(k, generation)
  }

  function clear(nextVersion: number): void {
    version = nextVersion
    generation++
    if (cells.size <= maxEntries) return
    for (const k of cells.keys()) {
      if (pending.has(k)) continue
      if ((filledIn.get(k) ?? -1) < generation - 1) {
        cells.delete(k)
        filledIn.delete(k)
      }
    }
  }

  return {
    get,
    isFresh,
    fill,
    setProvisional,
    settleProvisional,
    clear,
    get version() {
      return version
    },
    get size() {
      return cells.size
    },
  }
}
