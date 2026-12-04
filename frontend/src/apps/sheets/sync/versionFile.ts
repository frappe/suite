import type { SavedCopy } from './copy'
import { fromFiles, type CopyFile } from './copyFiles'
import type { Step } from './steps'

const SCHEMA = 'sheets-sync/1'
const NEWLINE = 10

interface VersionHead {
  schema: string
  rev: number
  copies: [rev: number, sizes: number[]][]
  changes: [rev: number, size: number][]
  voided: number[]
}

export interface StoredVersion {
  rev: number
  copy: SavedCopy
  changes: { rev: number; ops: Step[] }[]
  oldCopy: (rev: number) => SavedCopy
}

async function unpack<Value>(part: Uint8Array<ArrayBuffer>): Promise<Value> {
  const text = new Response(part).body?.pipeThrough(new DecompressionStream('gzip'))
  return new Response(text).json()
}

function readHead(line: Uint8Array): VersionHead | null {
  try {
    const head: VersionHead = JSON.parse(new TextDecoder().decode(line))
    return head.schema === SCHEMA ? head : null
  } catch {
    return null
  }
}

export async function readVersion(bytes: Uint8Array<ArrayBuffer>): Promise<StoredVersion | null> {
  const headEnd = bytes.indexOf(NEWLINE)
  const head = headEnd < 0 ? null : readHead(bytes.subarray(0, headEnd))
  if (!head) return null
  let at = headEnd + 1
  const take = (size: number) => bytes.subarray(at, (at += size))

  const copies = new Map<number, SavedCopy>()
  for (const [rev, sizes] of head.copies) {
    const files = sizes.map(take)
    copies.set(rev, fromFiles(await Promise.all(files.map((file) => unpack<CopyFile>(file)))))
  }
  const changes: StoredVersion['changes'] = []
  for (const [rev, size] of head.changes) {
    const part = take(size)
    if (head.voided.includes(rev)) continue
    const { ops } = await unpack<{ ops: Step[] }>(part)
    changes.push({ rev, ops })
  }
  const oldCopy = (rev: number) => {
    const copy = copies.get(rev)
    if (!copy) throw new Error(`The version has no saved copy at ${rev}`)
    return copy
  }
  return { rev: head.rev, copy: oldCopy(head.copies[0]?.[0] ?? 0), changes, oldCopy }
}
