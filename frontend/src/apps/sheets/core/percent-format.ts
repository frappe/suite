import { getTokens } from '@ironcalc/wasm'

interface RefToken {
  sheet?: string
  row: number
  column: number
}

export type NumFmtAt = (sheet: string | null, row: number, col: number) => string

export function percentFormatFor(formula: string, numFmtAt: NumFmtAt): string | null {
  if (!formula.startsWith('=') || !/[*/]/.test(formula)) return null
  let tokens
  try {
    tokens = getTokens(formula.slice(1))
  } catch {
    return null
  }
  let ref: RefToken | null = null
  let afterDivide = false
  let operandDue = true
  for (const { token } of tokens) {
    if (token === 'LeftParenthesis') {
      if (afterDivide) return null
      operandDue = true
      continue
    }
    if (token === 'RightParenthesis') {
      operandDue = false
      continue
    }
    if (typeof token !== 'object' || token == null) return null
    const [kind, value] = Object.entries(token)[0] ?? []
    if (kind === 'Number') {
      afterDivide = false
      operandDue = false
    } else if (kind === 'Product') {
      afterDivide = value === 'Divide'
      operandDue = true
    } else if ((kind === 'Addition' || kind === 'Sum') && value === 'Minus' && operandDue) {
      continue
    } else if (kind === 'Reference') {
      if (ref || afterDivide) return null
      if (
        !value ||
        typeof value !== 'object' ||
        !('row' in value) ||
        typeof value.row !== 'number' ||
        !('column' in value) ||
        typeof value.column !== 'number' ||
        ('sheet' in value && value.sheet !== undefined && typeof value.sheet !== 'string')
      )
        return null
      ref = { row: value.row, column: value.column }
      if ('sheet' in value && typeof value.sheet === 'string') ref.sheet = value.sheet
      operandDue = false
    } else {
      return null
    }
  }
  if (!ref) return null
  const fmt = numFmtAt(ref.sheet ?? null, ref.row, ref.column)
  return fmt.includes('%') ? fmt : null
}
