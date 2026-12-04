import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

import type { SavedCopy } from './copy'
import type { Change } from './steps'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'

const FILE_CHARS = 2_000_000

export interface CopyRequest {
  files: number
  rev: number
  revs: number[]
  old: [rev: number, files: number][]
  evaluateEach?: true
}

interface CopyFile {
  files?: number
  head?: SavedCopy['head']
  chunks: SavedCopy['chunks']
}

export type CopyAnswer =
  | { apply: number; rev: number; files: string[] }
  | { apply: number; failed: number | null; reason: string }

const unpacked = (part: Uint8Array) => JSON.parse(gunzipSync(part).toString())

export function fromFiles(files: readonly CopyFile[]): SavedCopy {
  const head = files[0]?.head
  if (!head) throw new Error('A saved copy needs its first file')
  return { head, chunks: Object.assign({}, ...files.map((file) => file.chunks)) }
}

export function toFiles({ head, chunks }: SavedCopy): CopyFile[] {
  const first: CopyFile = { files: 1, head, chunks: {} }
  const files = [first]
  let chars = JSON.stringify(head).length
  for (const [name, chunk] of Object.entries(chunks)) {
    const size = JSON.stringify(chunk).length
    if (chars > 0 && chars + size > FILE_CHARS) {
      files.push({ chunks: {} })
      chars = 0
    }
    files.at(-1)!.chunks[name] = chunk
    chars += size
  }
  first.files = files.length
  return files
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
  request: CopyRequest,
  parts: readonly Uint8Array[],
  isMemoryLow: () => boolean,
): CopyAnswer {
  holdStill()
  const left = [...parts]
  const take = (count: number) => left.splice(0, count).map(unpacked)
  const copy = fromFiles(take(request.files))
  const changes: Change[] = take(request.revs.length)
  const old = new Map(request.old.map(([rev, files]) => [rev, fromFiles(take(files))]))
  const oldCopy = (rev: number) => {
    const found = old.get(rev)
    if (!found) throw new Error(`No saved copy at ${rev}`)
    return found
  }
  const workbook = new SharedWorkbook(copy, oldCopy)
  let failing: number | null = null
  try {
    for (const [at, change] of changes.entries()) {
      failing = request.revs[at] ?? null
      workbook.apply(change)
      if (request.evaluateEach) workbook.evaluate()
    }
    failing = null
    workbook.evaluate()
  } catch (error) {
    if (isMemoryLow() || isTooLarge(error)) throw error
    return { apply: APPLY_VERSION, failed: failing, reason: String(error).slice(0, 200) }
  }
  const { rev } = request
  const next = workbook.save(rev)
  const shown = shownIn(workbook, next)
  workbook.free()

  const again = new SharedWorkbook(next, oldCopy)
  again.evaluate()
  const isSame =
    JSON.stringify(again.save(rev)) === JSON.stringify(next) && shownIn(again, next) === shown
  if (!isSame) throw new Error('the saved copy does not open as the same sheet')
  again.free()
  const files = toFiles(next).map((file) =>
    gzipSync(JSON.stringify(file), { level: 6 }).toString('base64'),
  )
  return { apply: APPLY_VERSION, rev, files }
}
