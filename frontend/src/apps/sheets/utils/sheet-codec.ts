import { colLabel } from './cells.js'

const PACK_VERSION = 2

type Cells = Record<string, unknown>

interface SheetSnapshot {
  sheets: Record<string, Cells>
  current: string
}

type PackedRows = Record<string, unknown[]>

interface PackedSheets {
  v: typeof PACK_VERSION
  current: string
  sheets: Record<string, { rows: PackedRows }>
}

export function unpackSheet<Input>(data: Input): Input | SheetSnapshot {
  if (!_isPacked(data)) return data
  const sheets: Record<string, Cells> = {}
  const packed = data.sheets || {}
  for (const name of Object.keys(packed)) sheets[name] = _unpackRows(packed[name]?.rows)
  return { sheets, current: data.current || 'Sheet1' } satisfies SheetSnapshot
}

function _isPacked<Value>(data: Value): data is Value & Partial<PackedSheets> {
  return !!data && typeof data === 'object' && 'v' in data && data.v === PACK_VERSION
}

const _labelCache: string[] = []
function _label(c: number): string {
  for (let i = _labelCache.length; i <= c; i++) _labelCache[i] = colLabel(i)
  return _labelCache[c] ?? ''
}

function _unpackRows(rows: PackedRows | undefined) {
  const cells: Cells = {}
  if (!rows) return cells
  for (const r in rows) {
    const arr = rows[r]
    if (!arr) continue
    const suffix = String(+r + 1)
    for (let c = 0; c < arr.length; c++) {
      const v = arr[c]
      if (v === '' || v == null) continue
      cells[_label(c) + suffix] = v
    }
  }
  return cells
}
