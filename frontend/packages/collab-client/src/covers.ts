import * as yjs from 'yjs'

export function covers(body: Uint8Array, rows: Uint8Array[]): boolean {
  const doc = new yjs.Doc()
  try {
    yjs.applyUpdate(doc, body)
    const before = yjs.snapshot(doc)
    for (const row of rows) {
      yjs.applyUpdate(doc, row)
    }

    const nothingPending = doc.store.pendingStructs === null && doc.store.pendingDs === null
    return nothingPending && yjs.equalSnapshots(before, yjs.snapshot(doc))
  } catch {
    return false
  } finally {
    doc.destroy()
  }
}
