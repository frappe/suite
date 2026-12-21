import type { WorkbookClient } from '../core/client'
import type { BatchCommand, NonBatchCommand } from '../core/commands'
import { renameSheetInFormula } from '../engine/formula-adjust'
import { parseSparkline } from '../engine/sparkline'
import { colLabel, parseCellId } from './cells'
import { unpackSheet } from './sheet-codec'

export const MAX_ROW = 1048576
export const MAX_COL = 16384
export const MAX_NAME = 31
const BAD_NAME_CHAR = /[[\]:*?/\\]/
const BAD_NAME_CHARS = new RegExp(BAD_NAME_CHAR, 'g')
const FIRST_SHEET = 'Sheet1'
const READ_CHUNK = 5000

export interface LegacyFormulaCell {
  sheet: string
  row: number
  col: number
  input: string
}

export interface UnknownFormula {
  sheet: string
  cell: string
  formula: string
}

export interface LegacyPlan {
  commands: BatchCommand[]
  renamed: Record<string, string>
  current: string | null
  cells: number
  skipped: number
  formulas: LegacyFormulaCell[]
}

let seq = 0
function envelope() {
  return { id: `legacy-${seq++}`, actor: 'local', ts: Date.now() }
}
function command<T extends NonBatchCommand['type']>(
  type: T,
  payload: Extract<NonBatchCommand, { type: T }>['payload'],
): NonBatchCommand {
  // SAFETY: Extract pairs payload with this exact T discriminator; constructing the correlated union is the generic step TypeScript cannot distribute.
  return { ...envelope(), type, payload } as NonBatchCommand
}

const KEEP_AS_TEXT = /^(?:0\d|\+\d)[\d.]*$/

function asInput(v: unknown): string | null {
  if (typeof v === 'string') return v === '' ? null : KEEP_AS_TEXT.test(v) ? `'${v}` : v
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : null
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return null
}

export function ironcalcSheetName(name: string): string {
  return name.replace(BAD_NAME_CHARS, '_').slice(0, MAX_NAME) || 'Sheet'
}

export function validSheetName(name: string): boolean {
  return name !== '' && name.length <= MAX_NAME && !BAD_NAME_CHAR.test(name)
}

export function ironcalcSheetNames(names: string[]) {
  const taken = new Set<string>()
  const refused: string[] = []
  for (const name of names) {
    const key = name.toLowerCase()
    const valid = validSheetName(name)
    if (valid && !taken.has(key)) taken.add(key)
    else refused.push(name)
  }
  const out: Record<string, string> = {}
  for (const name of refused) {
    const base = ironcalcSheetName(name)
    let next = base
    for (let n = 2; taken.has(next.toLowerCase()); n++) {
      const suffix = ` (${n})`
      next = base.slice(0, MAX_NAME - suffix.length) + suffix
    }
    taken.add(next.toLowerCase())
    out[name] = next
  }
  return out
}

export function planLegacySheet(
  data: unknown,
  readDate = (typed: string) => typed,
): LegacyPlan | null {
  const snap = unpackSheet(data)
  if (!snap || typeof snap !== 'object') return null
  const sheets = 'sheets' in snap ? snap.sheets : undefined
  const current = 'current' in snap ? snap.current : undefined
  if (!sheets || typeof sheets !== 'object') return null
  const oldNames = Object.keys(sheets)
  if (!oldNames.length) return null

  const renamed = ironcalcSheetNames(oldNames)
  const newName = (n: string) => renamed[n] ?? n
  const names = oldNames.map(newName)
  const subs: NonBatchCommand[] = []

  const first = names[0] ?? FIRST_SHEET
  if (first !== FIRST_SHEET) {
    if (first.toLowerCase() === FIRST_SHEET.toLowerCase()) {
      subs.push(command('renameSheet', { sheet: FIRST_SHEET, name: '_legacy_' }))
      subs.push(command('renameSheet', { sheet: '_legacy_', name: first }))
    } else {
      subs.push(command('renameSheet', { sheet: FIRST_SHEET, name: first }))
    }
  }
  for (const name of names.slice(1)) subs.push(command('addSheet', { name }))

  let cells = 0
  let skipped = 0
  const formulas: LegacyFormulaCell[] = []
  for (const [oldName, map] of Object.entries(sheets)) {
    const sheet = newName(oldName)
    if (!map || typeof map !== 'object') continue
    for (const [id, value] of Object.entries(map)) {
      let input = asInput(value)
      const pos = parseCellId(id)
      if (input == null || !pos || pos.row + 1 > MAX_ROW || pos.col + 1 > MAX_COL) {
        if (value != null && value !== '') skipped++
        continue
      }
      if (input.startsWith('=')) {
        for (const [from, to] of Object.entries(renamed))
          input = renameSheetInFormula(input, from, to)
      }
      input = readDate(input)
      const row = pos.row + 1
      const col = pos.col + 1
      subs.push(command('setInput', { sheet, row, col, input }))
      cells++
      if (input.startsWith('=') && !parseSparkline(input)) formulas.push({ sheet, row, col, input })
    }
  }

  const open = typeof current === 'string' && oldNames.includes(current) ? newName(current) : null
  const commands: BatchCommand[] = subs.length
    ? [{ ...envelope(), type: 'batch', payload: { commands: subs } }]
    : []
  return { commands, renamed, current: open, cells, skipped, formulas }
}

type ConvertClient = Pick<WorkbookClient, 'dispatch' | 'idle' | 'onCommandError'>

export async function applyLegacyPlan(
  client: ConvertClient,
  plan: LegacyPlan,
): Promise<{ ok: boolean; error?: string }> {
  let error: string | undefined
  const ids = new Set(plan.commands.map((c) => c.id))
  const off = client.onCommandError((f) => {
    if (ids.has(f.command.id)) error = f.error
  })
  try {
    for (const cmd of plan.commands) client.dispatch(cmd)
    await client.idle()
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  } finally {
    off()
  }
  return error === undefined ? { ok: true } : { ok: false, error }
}

export async function unknownFunctionCells(
  client: Pick<WorkbookClient, 'readCells'>,
  formulas: LegacyFormulaCell[],
): Promise<UnknownFormula[]> {
  const out: UnknownFormula[] = []
  const bySheet = new Map<string, LegacyFormulaCell[]>()
  for (const f of formulas) {
    const list = bySheet.get(f.sheet) ?? []
    list.push(f)
    bySheet.set(f.sheet, list)
  }
  for (const [sheet, list] of bySheet) {
    for (let i = 0; i < list.length; i += READ_CHUNK) {
      const chunk = list.slice(i, i + READ_CHUNK)
      const res = await client.readCells({
        sheet,
        cells: chunk.map(({ row, col }) => ({ row, col })),
        what: ['display'],
      })
      res.cells.forEach((c, j) => {
        const f = chunk[j]
        if (f && c.display === '#NAME?')
          out.push({ sheet, cell: colLabel(f.col - 1) + f.row, formula: f.input })
      })
    }
  }
  return out
}
