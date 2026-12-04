import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

import type { SavedCopy } from './copy'
import type { Change } from './steps'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'

const FILE_CHARS = 2_000_000

export interface CopyRequest {
  rev: number
  revs: number[]
  onlyTry: boolean
}

interface CopyFile {
  files?: number
  head?: SavedCopy['head']
  chunks: SavedCopy['chunks']
}

type CopyAnswer = { apply: number } & ({ files: string[] } | { failed: number | null })

const unpacked = (part: Uint8Array) => JSON.parse(gunzipSync(part).toString())

export function fromFiles(files: readonly CopyFile[]): SavedCopy {
  const head = files[0]?.head
  if (!head) throw new Error('A saved copy needs its first file')
  return { head, chunks: Object.assign({}, ...files.map((file) => file.chunks)) }
}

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

function takeCopy(parts: Uint8Array[]): SavedCopy {
  const first: CopyFile = unpacked(parts.shift()!)
  return fromFiles([first, ...parts.splice(0, (first.files ?? 1) - 1).map(unpacked)])
}

function shownIn(workbook: SharedWorkbook, { head, chunks }: SavedCopy): string {
  const hash = createHash('sha256')
  for (const tab of head.tabs) {
    const cols = workbook.lists.line(tab.id, 'col')
    for (const [name] of tab.chunks ?? [])
      for (const [row, texts] of chunks[name]?.rows ?? []) {
        let at = 0
        for (const text of texts) {
          if (typeof text === 'number') {
            at += text
            continue
          }
          const shown = workbook.shown(tab.id, row, cols?.at(at) ?? '')
          hash.update(JSON.stringify([row, at, shown]))
          at++
        }
      }
  }
  return hash.digest('hex')
}

const isTooLarge = (error: unknown) =>
  error instanceof RangeError && !error.message.includes('call stack')

function holdStill() {
  const now = Date.now()
  Date.now = () => now
  Math.random = () => 0.5
}

export function nextCopy(
  { rev, revs, onlyTry }: CopyRequest,
  parts: readonly Uint8Array[],
  isMemoryLow: () => boolean,
): CopyAnswer {
  holdStill()
  const left = [...parts]
  const copy = takeCopy(left)
  const changes = left.splice(0, revs.length)
  const old = new Map<number, SavedCopy>()
  while (left.length) {
    const oldCopy = takeCopy(left)
    old.set(oldCopy.head.rev, oldCopy)
  }
  const oldCopy = (at: number) => {
    const found = old.get(at)
    if (!found) throw new Error(`No saved copy at ${at}`)
    return found
  }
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
    if (isBlamed(() => workbook.apply(change))) return { apply: APPLY_VERSION, failed: revs[i]! }
  }
  if (isBlamed(() => workbook.evaluate())) return { apply: APPLY_VERSION, failed: null }
  if (onlyTry) return { apply: APPLY_VERSION, files: [] }

  const next = workbook.save(rev)
  const shown = shownIn(workbook, next)
  workbook.free()

  const again = new SharedWorkbook(next, oldCopy)
  again.evaluate()
  const isSame =
    JSON.stringify(again.save(rev)) === JSON.stringify(next) && shownIn(again, next) === shown
  if (!isSame) throw new Error('the saved copy does not open as the same sheet')
  again.free()
  const files = toFiles(next).map((file) => gzipSync(JSON.stringify(file)).toString('base64'))
  return { apply: APPLY_VERSION, files }
}
