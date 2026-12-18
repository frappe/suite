import { getTokens } from '@ironcalc/wasm'

import { parseNumberFmt } from '../utils/format-number.js'
import type { NumFmtAt } from './percent-format.js'

const DATE_FUNCTIONS = new Set(['TODAY', 'NOW', 'DATE', 'DATEVALUE', 'EDATE', 'EOMONTH', 'WORKDAY'])

export function isDateFormat(fmt: string): boolean {
  return /[dy]/i.test(fmt.replace(/"[^"]*"/g, '').replace(/\\./g, '')) && !/general/i.test(fmt)
}

const DATE_TYPES = new Set(['date', 'datetime'])

export function isDateNumberFmt(fmt: unknown): boolean {
  const { type, pattern } = parseNumberFmt(fmt)
  return DATE_TYPES.has(type) || (type === 'custom' && isDateFormat(pattern ?? ''))
}

type Token = unknown

export function isDateDifference(formula: string, numFmtAt: NumFmtAt): boolean {
  if (!formula.startsWith('=')) return false
  let tokens: Token[]
  try {
    tokens = getTokens(formula.slice(1)).map((t) => t.token)
  } catch {
    return false
  }
  let depth = 0
  let at = -1
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === 'LeftParenthesis') depth++
    else if (t === 'RightParenthesis') depth--
    else if (depth === 0 && _kind(t)[0] !== 'Reference' && _kind(t)[0] !== 'Ident') {
      if (_isMinus(t) && i > 0 && at === -1) at = i
      else return false
    }
  }
  if (at === -1) return false
  return _isDate(tokens.slice(0, at), numFmtAt) && _isDate(tokens.slice(at + 1), numFmtAt)
}

function _isDate(side: Token[], numFmtAt: NumFmtAt): boolean {
  const [kind, value] = _kind(side[0])
  if (side.length === 1 && kind === 'Reference') {
    if (
      !value ||
      typeof value !== 'object' ||
      !('row' in value) ||
      typeof value.row !== 'number' ||
      !('column' in value) ||
      typeof value.column !== 'number' ||
      ('sheet' in value && value.sheet !== undefined && typeof value.sheet !== 'string')
    )
      return false
    const sheet = 'sheet' in value && typeof value.sheet === 'string' ? value.sheet : null
    return isDateFormat(numFmtAt(sheet, value.row, value.column))
  }
  return (
    kind === 'Ident' &&
    DATE_FUNCTIONS.has(String(value).toUpperCase()) &&
    side[1] === 'LeftParenthesis' &&
    side[side.length - 1] === 'RightParenthesis'
  )
}

function _kind(t: Token): [string?, unknown?] {
  return t && typeof t === 'object' ? (Object.entries(t)[0] ?? []) : []
}

function _isMinus(t: Token): boolean {
  const [kind, value] = _kind(t)
  return (kind === 'Addition' || kind === 'Sum') && value === 'Minus'
}
