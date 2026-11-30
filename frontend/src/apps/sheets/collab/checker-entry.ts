import { covers, judge } from '@suite/collab-client'

import { readFrames } from './child-input'
import { sheetsFault } from './fault'

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
  Reflect.deleteProperty(globalThis, name)
}

function gc() {
  if (typeof globalThis.gc !== 'function') throw new Error('The checker requires Node --expose-gc')
  globalThis.gc()
}

const stdinChunks: Buffer[] = []

function judgeInput() {
  const [headerFrame, checkpointFrame, ...rows] = readFrames(Buffer.concat(stdinChunks))
  stdinChunks.length = 0
  const header: unknown = JSON.parse(headerFrame!.toString())
  if (
    !header ||
    typeof header !== 'object' ||
    !('mode' in header) ||
    (header.mode !== 'judge' && header.mode !== 'covers')
  )
    throw new Error('Invalid checker mode')
  const checkpoint = checkpointFrame?.length ? checkpointFrame : null
  const answer =
    header.mode === 'covers'
      ? { covered: checkpoint !== null && covers(checkpoint, rows) }
      : judge(checkpoint, rows, sheetsFault, gc)
  process.stdout.write(JSON.stringify({ ...answer, yjs: __CHECKER_YJS__ }))
}

process.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk))
process.stdin.on('end', judgeInput)
