import { setFlagsFromString } from 'node:v8'
import { initSync } from '@ironcalc/wasm'

import { nextCopy, type CopyRequest } from '../sync/nextCopy'
import { agentAnswer, valuesAnswer, type AgentHeader } from './agent'
import { readFrames } from './child-input'
import { convertSheetsData } from './conversion'

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
  Reflect.deleteProperty(globalThis, name)
}

interface ConverterInput extends AgentHeader {
  legacy?: { sheets_data: string | null }
  maxState?: number
  copy?: CopyRequest
}

const VALUES_WASM_PAGES = 16_384
const WASM_PAGE = 65_536

const stdinChunks: Buffer[] = []

async function convertInput() {
  const [headerFrame, ...parts] = readFrames(Buffer.concat(stdinChunks))
  stdinChunks.length = 0
  /* SAFETY: suite/content/convert.py writes {legacy, maxState} from the Sheets read_old
   * result, or {} for version probes. suite/sheets/content/agent.py writes agent headers
   * and document parts. The conversion owner checks unsupported nested legacy content. */
  const input = JSON.parse(headerFrame!.toString()) as ConverterInput

  let result: Awaited<ReturnType<typeof convertSheetsData>> | undefined
  if (input.values || input.copy) setFlagsFromString(`--wasm-max-mem-pages=${VALUES_WASM_PAGES}`)
  let wasm: ReturnType<typeof initSync> | undefined
  if (input.legacy || input.values || input.copy)
    wasm = initSync({ module: Buffer.from(__IRONCALC_WASM__, 'base64') })
  if (input.legacy) {
    result = await convertSheetsData(input.legacy.sheets_data, input.maxState ?? 0)
  }
  const answer =
    result?.kind === 'converted'
      ? { ...result, state: Buffer.from(result.state).toString('base64') }
      : result
  const isMemoryLow = () =>
    (wasm?.memory.buffer.byteLength ?? 0) > (VALUES_WASM_PAGES * WASM_PAGE) / 2
  const copy = input.copy ? { copy: nextCopy(input.copy, parts, isMemoryLow) } : undefined
  const agent = input.values ? await valuesAnswer(parts) : agentAnswer(input, parts)
  process.stdout.write(
    JSON.stringify({ ...answer, ...agent, ...copy, version: __CONVERTER_VERSION__ }),
  )
}

process.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk))
process.stdin.on('end', () => void convertInput())
