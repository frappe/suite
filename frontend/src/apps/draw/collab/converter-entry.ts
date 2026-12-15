import { readFrames } from './child-input'
import { convertLegacy, type LegacyDrawing } from './conversion'

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
  Reflect.deleteProperty(globalThis, name)
}

interface ConverterInput {
  legacy?: LegacyDrawing
  maxState?: number
}

const stdinChunks: Buffer[] = []

function readInput(frame: Buffer | undefined): ConverterInput {
  const input: unknown = JSON.parse(frame?.toString() ?? '{}')
  if (!input || typeof input !== 'object') return {}
  const read: ConverterInput = {}
  if ('legacy' in input && input.legacy && typeof input.legacy === 'object') {
    read.legacy = { scene: 'scene' in input.legacy ? input.legacy.scene : null }
  }
  if ('maxState' in input && typeof input.maxState === 'number') read.maxState = input.maxState
  return read
}

function convertInput() {
  const [headerFrame] = readFrames(Buffer.concat(stdinChunks))
  stdinChunks.length = 0
  const input = readInput(headerFrame)
  const result =
    input.legacy && input.maxState !== undefined
      ? convertLegacy(input.legacy, input.maxState)
      : undefined
  const answer =
    result?.kind === 'converted'
      ? { ...result, state: Buffer.from(result.state).toString('base64') }
      : result
  process.stdout.write(JSON.stringify({ ...answer, version: __CONVERTER_VERSION__ }))
}

process.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk))
process.stdin.on('end', convertInput)
