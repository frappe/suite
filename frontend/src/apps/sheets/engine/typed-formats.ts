import { parseCellId } from '../utils/cells'
import { displayNumber, parseNumberFmt } from '../utils/format-number'
import { numFmtFromEngine, numFmtToZ, zToNumFmt } from './xlsx-io'

type Command = (type: string, payload: unknown) => unknown

export interface Rect {
  r0: number
  c0: number
  r1: number
  c1: number
}

export interface TypedFormatDeps {
  dispatch: (cmd: unknown) => void
  command: Command
  readInputs: (sheet: string, rect: Rect) => Promise<string[][]>
}

const NUMBER = /^(-?)(\d+\.?\d*|\.\d+)$/
const SHOWN = /^-?([$€£₹]?)[\d,]+(?:\.(\d+))?([%€]?)$/

export function withTypedFormat(input: string, shown: string): string {
  const [, sign = '', digits] = NUMBER.exec(input) ?? []
  if (digits === undefined) return input
  const [, symbol, decimals = '', unit = ''] = SHOWN.exec(shown) ?? []
  if (symbol === undefined || !(symbol || unit || shown.includes(','))) return input
  const amount = unit === '%' ? String(Number((Number(digits) * 100).toPrecision(15))) : digits
  if (amount.includes('e')) return input
  const [whole = '', fraction = ''] = amount.split('.')
  const grouped = (whole || '0').replace(/\B(?=(\d{3})+$)/g, ',')
  const padded = fraction.padEnd(decimals.length, '0')
  return `${sign}${symbol}${grouped}${padded && `.${padded}`}${unit}`
}

const ENGINE_DIGITS = 15
const ORDERED_DATE = /^(?:d{1,2}[-/.]m{1,2}|m{1,2}[-/.]d{1,2})[-/.]y/i

export function insertedLineFormat(code: string): string {
  return ORDERED_DATE.test(code) ? '' : numFmtFromEngine(code, { dates: true })
}

export function exactInput(input: string, typed: string | undefined): string {
  if (!typed || typed.replace(/\D/g, '').length <= ENGINE_DIGITS) return input
  const exact = NUMBER.test(typed) ? typed : String(displayNumber(typed))
  const n = Number(exact)
  return Math.abs(n - Number(input)) <= Math.abs(n) * 1e-14 ? exact : input
}

export function showsPercent(shown: string, numberFormat: unknown): boolean {
  if (!numberFormat) return SHOWN.exec(shown)?.[3] === '%'
  return parseNumberFmt(zToNumFmt(numFmtToZ(numberFormat))).type === 'percentage'
}

export function typedAsPercent(input: string): string {
  const n = Number(input)
  if (!NUMBER.test(input) || Math.abs(n) < 1) return input
  return String(Number((n / 100).toPrecision(ENGINE_DIGITS)))
}

function resetFormatCommands(ids: string[], sheet: string, command: Command): unknown[] {
  const out = []
  for (const id of ids) {
    const p = parseCellId(id)
    if (!p) continue
    const range = { r1: p.row + 1, c1: p.col + 1, r2: p.row + 1, c2: p.col + 1 }
    out.push(command('setRangeStyle', { sheet, range, style: { num_fmt: 'general' } }))
  }
  return out
}

export async function clearTypedFormats(
  ids: string[],
  sheet: string,
  { dispatch, command, readInputs }: TypedFormatDeps,
): Promise<void> {
  const resets = resetFormatCommands(ids, sheet, command)
  if (!resets.length) return
  dispatch(command('batch', { commands: resets }))
  const cells = ids.flatMap((id) => parseCellId(id) ?? [])
  const rect = {
    r0: Math.min(...cells.map((p) => p.row)),
    c0: Math.min(...cells.map((p) => p.col)),
    r1: Math.max(...cells.map((p) => p.row)),
    c1: Math.max(...cells.map((p) => p.col)),
  }
  const inputs = await readInputs(sheet, rect)
  const writes = []
  for (const p of cells) {
    const input = inputs[p.row - rect.r0]?.[p.col - rect.c0]
    if (!input || input.startsWith('=')) continue
    writes.push(command('setInput', { sheet, row: p.row + 1, col: p.col + 1, input }))
  }
  if (writes.length) dispatch(command('batch', { commands: writes }))
}
