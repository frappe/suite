import { setFlagsFromString } from 'node:v8'
import { initSync, type InitOutput } from '@ironcalc/wasm'

import { agentRequest, type AgentRequest } from '../sync/agentRequest'
import { reserveMemory } from '../sync/engine'
import { yjsCopy } from '../sync/fromYjs'
import { importedCopy } from '../sync/importWorkbook'
import { nextCopy, type CopyRequest } from '../sync/nextCopy'
import { APPLY_VERSION } from '../sync/version'
import { xlsxAnswer, type XlsxRequest } from '../sync/xlsxDownload'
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
  agent?: AgentRequest
  xlsx?: XlsxRequest
  workbook?: true
  yjs?: true
}

const VALUES_WASM_PAGES = 16_384
const WASM_PAGE = 65_536

const stdinChunks: Buffer[] = []

function imported([file]: readonly Buffer[], wasm: InitOutput | undefined) {
  if (!file || !wasm) throw new Error('An import needs its workbook and the engine')
  return importedCopy(file, (cells) => reserveMemory(wasm, cells))
}

async function convertInput() {
  const [headerFrame, ...parts] = readFrames(Buffer.concat(stdinChunks))
  stdinChunks.length = 0
  /* SAFETY: suite/content/convert.py writes {legacy, maxState} from the Sheets read_old
   * result, or {} for version probes. suite/sheets/content/agent.py writes agent headers
   * and document parts. The conversion owner checks unsupported nested legacy content. */
  const input = JSON.parse(headerFrame!.toString()) as ConverterInput

  let result: Awaited<ReturnType<typeof convertSheetsData>> | undefined
  const usesSync = input.copy || input.agent || input.xlsx || input.workbook || input.yjs
  if (input.values || usesSync) setFlagsFromString(`--wasm-max-mem-pages=${VALUES_WASM_PAGES}`)
  let wasm: InitOutput | undefined
  if (input.legacy || input.values || usesSync)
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
  const fromImport = input.workbook && imported(parts, wasm)
  const fromYjs = input.yjs && yjsCopy(parts, isMemoryLow)
  const agent = input.xlsx
    ? await xlsxAnswer(input.xlsx, parts)
    : input.agent
      ? await agentRequest(input.agent, parts)
      : input.values
        ? await valuesAnswer(parts)
        : agentAnswer(input, parts)
  const sync = usesSync && { ...copy, ...fromImport, ...fromYjs, apply: APPLY_VERSION }
  process.stdout.write(
    JSON.stringify({ ...answer, ...agent, ...sync, version: __CONVERTER_VERSION__ }),
  )
}

process.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk))
process.stdin.on('end', () => void convertInput())
