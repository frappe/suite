import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

import { tablesToHtml, type TypedGrid } from '../collab/html'
import { copiedDayFirst } from '../core/date-order'
import type { SavedCopy } from './copy'
import { fromFiles, type CopyFile } from './copyFiles'
import { Line } from './ids'
import { plannedImport, typedImport } from './importWorkbook'
import type { Change } from './steps'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'

const FILE_CHARS = 2_000_000
const TEXT_CHARS = 1_000_000
const FAST_CELLS = 20_000

export interface CopyRequest {
  rev: number
  revs: number[]
  onlyTry: boolean
}

type CopyAnswer = { files: string[]; html: string; fast: string | null } | { failed: number | null }

export const unpacked = (part: Uint8Array) => JSON.parse(gunzipSync(part).toString())

export function toFiles({ head, chunks }: SavedCopy): CopyFile[] {
  const groups: SavedCopy['chunks'][] = []
  let chars = Infinity
  for (const [name, chunk] of Object.entries(chunks)) {
    const size = JSON.stringify(chunk).length
    if (chars + size > FILE_CHARS) {
      groups.push({})
      chars = 0
    }
    groups.at(-1)![name] = chunk
    chars += size
  }
  if (groups.length <= 1) return [{ files: 1, head, chunks }]
  const rest = groups.map((group) => ({ chunks: group }))
  return [{ files: rest.length + 1, head, chunks: {} }, ...rest]
}

export function packedFiles(copy: SavedCopy): string[] {
  return toFiles(copy).map((file) => gzipSync(JSON.stringify(file)).toString('base64'))
}

function packedFast(workbook: SharedWorkbook, head: SavedCopy['head']): string | null {
  if (head.cells < FAST_CELLS) return null
  try {
    return gzipSync(workbook.saveFast(head, APPLY_VERSION), { level: 1 }).toString('base64')
  } catch {
    return null
  }
}

function takeCopy(parts: Uint8Array[]): SavedCopy {
  const first: CopyFile = unpacked(parts.shift()!)
  return fromFiles([first, ...parts.splice(0, (first.files ?? 1) - 1).map(unpacked)])
}

export function* cellsIn({ chunks }: SavedCopy, tab: SavedCopy['head']['tabs'][number]) {
  const cols = new Line(tab.cols)
  for (const [name] of tab.chunks ?? [])
    for (const [row, texts] of chunks[name]?.rows ?? []) {
      let at = 0
      for (const text of texts) {
        if (typeof text === 'number') at += text
        else yield { row, at, col: cols.at(at++) ?? '', text }
      }
    }
}

function shownIn(workbook: SharedWorkbook, copy: SavedCopy): string {
  const hash = createHash('sha256')
  for (const tab of copy.head.tabs)
    for (const { row, at, col } of cellsIn(copy, tab))
      hash.update(JSON.stringify([row, at, workbook.shown(tab.id, row, col)]))
  return hash.digest('hex')
}

export function textIn(workbook: SharedWorkbook, copy: SavedCopy): string {
  let chars = 0
  const asShown = workbook.dateOrder === 'dmy' ? copiedDayFirst : (text: string) => text
  const sheets = copy.head.tabs.flatMap((tab) => {
    const rows = workbook.lists.line(tab.id, 'row')
    if (!rows) return []
    const grid: TypedGrid = new Map()
    for (const { row, at, col } of cellsIn(copy, tab)) {
      const text = chars < TEXT_CHARS && workbook.cellText(tab.id, row, col)
      if (!text) continue
      chars += text.length
      const pos = rows.pos(row)
      const cells = grid.get(pos) ?? new Map<number, string>()
      grid.set(pos, cells.set(at, asShown(text)))
    }
    return [{ name: tab.name, grid }]
  })
  return tablesToHtml(sheets)
}

const isTooLarge = (error: unknown) =>
  error instanceof RangeError && !error.message.includes('call stack')

function holdStill() {
  const now = Date.now()
  Date.now = () => now
  Math.random = () => 0.5
}

interface OpenParts {
  copy: SavedCopy
  changes: Uint8Array[]
  oldCopy: (rev: number) => SavedCopy
}

export function openParts(parts: readonly Uint8Array[], changeCount: number): OpenParts {
  const left = [...parts]
  const copy = takeCopy(left)
  const changes = left.splice(0, changeCount)
  const old = new Map<number, SavedCopy>([[copy.head.rev, copy]])
  while (left.length) {
    const loaded = takeCopy(left)
    old.set(loaded.head.rev, loaded)
  }
  const oldCopy = (rev: number) => {
    const found = old.get(rev)
    if (!found) throw new Error(`No saved copy at ${rev}`)
    return found
  }
  return { copy, changes, oldCopy }
}

export function nextCopy(
  { rev, revs, onlyTry }: CopyRequest,
  parts: readonly Uint8Array[],
  isMemoryLow: () => boolean,
): CopyAnswer {
  holdStill()
  const { copy, changes, oldCopy } = openParts(parts, revs.length)
  const isBlamed = (work: () => void) => {
    try {
      work()
      return false
    } catch (error) {
      if (isMemoryLow() || isTooLarge(error)) throw error
      return true
    }
  }
  const workbook = new SharedWorkbook(copy, oldCopy)
  workbook.evaluate()
  for (const [i, packed] of changes.entries()) {
    const change: Change = unpacked(packed)
    if (isBlamed(() => workbook.apply(change))) return { failed: revs[i]! }
  }
  if (isBlamed(() => workbook.evaluate())) return { failed: null }
  if (onlyTry) return { files: [], html: '', fast: null }

  const next = workbook.save(rev)
  const shown = shownIn(workbook, next)
  const html = textIn(workbook, next)
  workbook.free()

  const again = new SharedWorkbook(next, oldCopy)
  again.evaluate()
  const saved = again.save(rev)
  const isSame = JSON.stringify(saved) === JSON.stringify(next) && shownIn(again, next) === shown
  if (!isSame) throw new Error('the saved copy does not open as the same sheet')
  const fast = packedFast(again, saved.head)
  again.free()
  return { files: packedFiles(next), html, fast }
}

function calculatedFast(workbook: SharedWorkbook, head: SavedCopy['head']): string | null {
  if (head.cells < FAST_CELLS) return null
  try {
    if (!workbook.isCalculated) workbook.evaluate()
  } catch {
    return null
  }
  return packedFast(workbook, head)
}

export function importedCopy(file: Uint8Array, reserve: (cells: number) => void = () => {}) {
  const planned = plannedImport(unpacked(file))
  const { workbook, notes } = typedImport(planned, reserve)
  const copy = workbook.save(0)
  const answer = { files: packedFiles(copy), html: textIn(workbook, copy), notes: notes() }
  return { ...answer, fast: calculatedFast(workbook, copy.head) }
}
