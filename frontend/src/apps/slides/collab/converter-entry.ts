import { JSDOM } from 'jsdom'
import { applyUpdate, Doc } from 'yjs'

import { readFrames } from './child-input'
import { convertLegacy, type LegacyDeck } from './conversion'
import { deckJson } from './deckJson'

type ConverterInput =
  | { legacy: LegacyDeck; maxState: number }
  | { deck: true }
  | Record<string, never>

const { window } = new JSDOM('')
function isWindowKey(name: string): name is Extract<keyof typeof window, string> {
  return name in window
}
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis) && isWindowKey(name)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => window[name],
    })
  }
}

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
  Reflect.deleteProperty(globalThis, name)
  Reflect.deleteProperty(window, name)
}

const stdinChunks: Buffer[] = []

function logDeck(input: ConverterInput, parts: Buffer[]) {
  if (!('deck' in input)) {
    return undefined
  }

  const doc = new Doc()
  for (const part of parts) {
    if (part.length) {
      applyUpdate(doc, part)
    }
  }

  return deckJson(doc)
}

function convertInput() {
  const [headerFrame, ...parts] = readFrames(Buffer.concat(stdinChunks))
  stdinChunks.length = 0
  // SAFETY: suite/content/convert.py constructs {legacy, maxState} from the app read_old result, or {} for version probes.
  const input = JSON.parse(headerFrame!.toString()) as ConverterInput
  const result = 'legacy' in input ? convertLegacy(input.legacy, input.maxState) : undefined
  const answer =
    result?.kind === 'converted'
      ? { ...result, state: Buffer.from(result.state).toString('base64') }
      : result

  const deck = logDeck(input, parts)
  process.stdout.write(JSON.stringify({ ...answer, deck, version: __CONVERTER_VERSION__ }))
}

process.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk))
process.stdin.on('end', convertInput)
