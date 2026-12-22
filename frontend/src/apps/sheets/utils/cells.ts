export function colLabel(idx: number): string {
  let s = ''
  idx++
  while (idx > 0) {
    s = String.fromCharCode(64 + (idx % 26 || 26)) + s
    idx = Math.floor((idx - 1) / 26)
  }
  return s
}

export function cellId(row: number, col: number): string {
  return colLabel(col) + (row + 1)
}

export function cellKey(row: number, col: number): number {
  return row * 16384 + col
}

export function cellOfKey(key: number) {
  const row = Math.floor(key / cellKey(1, 0))
  return { row, col: key - cellKey(row, 0) }
}

export function firstKeyAt(keys: Float64Array, key: number): number {
  let lo = 0
  let hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (keys[mid]! < key) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function parseCellId(id: string): { row: number; col: number } | null {
  const n = id.length
  let i = 0
  let col = 0
  for (; i < n; i++) {
    const ch = id.charCodeAt(i)
    if (ch < 65 || ch > 90) break
    col = col * 26 + ch - 64
  }
  if (i === 0 || i === n) return null
  let row = 0
  for (let j = i; j < n; j++) {
    const ch = id.charCodeAt(j)
    if (ch < 48 || ch > 57) return null
    row = row * 10 + ch - 48
  }
  return { row: row - 1, col: col - 1 }
}
