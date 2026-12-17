import { covers, judge } from '@suite/collab-client'

import { runChild } from './child-input'
import { drawFault } from './fault'

function gc() {
  if (typeof globalThis.gc !== 'function') throw new Error('The checker requires Node --expose-gc')
  globalThis.gc()
}

function verdictOn(mode: 'judge' | 'covers', checkpoint: Uint8Array | null, rows: Uint8Array[]) {
  if (mode === 'covers') {
    return { covered: checkpoint !== null && covers(checkpoint, rows) }
  }

  return judge(checkpoint, rows, drawFault, gc)
}

runChild(([headerFrame, checkpointFrame, ...rows]) => {
  const header: unknown = JSON.parse(headerFrame?.toString() ?? 'null')
  if (
    !header ||
    typeof header !== 'object' ||
    !('mode' in header) ||
    (header.mode !== 'judge' && header.mode !== 'covers')
  )
    throw new Error('Invalid checker mode')
  const checkpoint = checkpointFrame?.length ? checkpointFrame : null
  return { ...verdictOn(header.mode, checkpoint, rows), yjs: __CHECKER_YJS__ }
})
