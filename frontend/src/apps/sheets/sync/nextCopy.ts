import type { SavedCopy } from './copy'
import type { Step } from './steps'
import { SharedWorkbook } from './workbook'

interface SavedChange {
  rev: number
  ops: Step[]
}

const decoder = new TextDecoder()

export function nextCopy(parts: readonly Uint8Array[]): SavedCopy {
  const [from, changes, ...old] = parts.map((part) => decoder.decode(part))
  if (from === undefined || changes === undefined) throw new Error('A saved copy needs its changes')
  const copy: SavedCopy = JSON.parse(from)
  const oldCopies = new Map<number, SavedCopy>()
  for (const text of old) {
    const oldCopy: SavedCopy = JSON.parse(text)
    oldCopies.set(oldCopy.head.rev, oldCopy)
  }
  const workbook = new SharedWorkbook(copy, (rev) => {
    const found = oldCopies.get(rev)
    if (!found) throw new Error(`No saved copy at ${rev}`)
    return found
  })
  let rev = copy.head.rev
  const saved: SavedChange[] = JSON.parse(changes)
  for (const change of saved) {
    workbook.apply(change)
    rev = change.rev
  }
  const next = workbook.save(rev)
  workbook.free()
  return next
}
