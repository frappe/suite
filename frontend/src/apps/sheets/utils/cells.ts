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

export function parseCellId(id: string): { row: number; col: number } | null {
  const m = id.match(/^([A-Z]+)(\d+)$/)
  if (!m) return null
  const [, letters = '', digits = ''] = m
  return {
    row: parseInt(digits) - 1,
    col: letters.split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1,
  }
}
