import init, { type InitOutput } from '@ironcalc/wasm'
import packedEngine from '@ironcalc/wasm/wasm_bg.wasm?gzipped-url'

import { isDecompressionSupported } from '../utils/compress'

let loading: Promise<InitOutput> | undefined

export function loadEngine(): Promise<InitOutput> {
  loading ??= startEngine().catch((error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}

async function startEngine(): Promise<InitOutput> {
  if (!packedEngine || !isDecompressionSupported()) return init()

  const answer = await fetch(packedEngine)
  if (!answer.ok || !answer.body) {
    throw new Error(`The calculation engine answered ${answer.status}`)
  }
  const engine = answer.body.pipeThrough(new DecompressionStream('gzip'))
  const headers = { 'Content-Type': 'application/wasm' }
  return init({ module_or_path: new Response(engine, { headers }) }).catch(() => init())
}
