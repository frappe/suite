const CELL = String.raw`(\$?)([A-Z]{1,3})(\$?)(\d+)`
const REF = new RegExp(String.raw`(?<![\w.$])${CELL}(?::${CELL})?(?![\w(!])`, 'giu')

function nextState(colAbs: boolean, rowAbs: boolean): [boolean, boolean] {
  if (colAbs && rowAbs) return [false, true]
  if (rowAbs) return [true, false]
  if (colAbs) return [false, false]
  return [true, true]
}

export function isRefToggle(e: KeyboardEvent): boolean {
  return e.key === 'F4' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey
}

function quotedSpans(value: string): [number, number][] {
  const spans: [number, number][] = []
  let i = 0
  while (i < value.length) {
    const q = value[i]
    if (q !== '"' && q !== "'") {
      i++
      continue
    }
    let j = i + 1
    while (j < value.length) {
      if (value[j] === q && value[j + 1] === q) j += 2
      else if (value[j] === q) break
      else j++
    }
    spans.push([i, j])
    i = j + 1
  }
  return spans
}

function cell(colAbs: boolean, col: string, rowAbs: boolean, row: string): string {
  return `${colAbs ? '$' : ''}${col}${rowAbs ? '$' : ''}${row}`
}

export function toggleRefAt(value: string, caret: number): { value: string; caret: number } | null {
  if (!value.startsWith('=')) return null
  const quoted = quotedSpans(value)
  for (const m of value.matchAll(REF)) {
    const start = m.index
    const end = start + m[0].length
    if (caret < start || caret > end) continue
    if (quoted.some(([a, b]) => start > a && start < b)) continue
    const [, colMark, col = '', rowMark, row = '', , col2, , row2 = ''] = m
    const [colAbs, rowAbs] = nextState(!!colMark, !!rowMark)
    let text = cell(colAbs, col, rowAbs, row)
    if (col2) text += ':' + cell(colAbs, col2, rowAbs, row2)
    return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length }
  }
  return null
}
