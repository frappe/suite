import { JSDOM } from 'jsdom'
import { applyUpdate, Doc } from 'yjs'

import { readFrames } from '@/apps/writer/collab/child-input'
import { convertLegacy } from '@/apps/writer/collab/conversion'
import { addInnerText } from '@/apps/writer/collab/headless-dom'
import type { LegacyBody } from '@/apps/writer/collab/legacy-read'
import { markdownOf } from '@/apps/writer/collab/markdown'
import { writerRender } from '@/apps/writer/collab/render'

type ConverterInput =
  | { legacy: LegacyBody; maxState: number }
  | { markdown: true }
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

addInnerText(window)

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
  Reflect.deleteProperty(globalThis, name)
  Reflect.deleteProperty(window, name)
}

const stdinChunks: Buffer[] = []

function logMarkdown(parts: Buffer[]) {
  const doc = new Doc()
  for (const part of parts) {
    if (part.length) applyUpdate(doc, part)
  }

  const { html } = writerRender(doc)
  return markdownOf(new DOMParser().parseFromString(html, 'text/html').body)
}

function convertInput() {
  const [headerFrame, ...parts] = readFrames(Buffer.concat(stdinChunks))
  stdinChunks.length = 0
  /* SAFETY: suite/content/convert.py writes {legacy, maxState} from the Writer read_old
   * result, or {} for version probes. suite/writer/content/converter.py writes {markdown}
   * with the update log parts. The conversion owner checks unsupported nested legacy content. */
  const input = JSON.parse(headerFrame.toString()) as ConverterInput

  const result = 'legacy' in input ? convertLegacy(input.legacy, input.maxState) : undefined
  const answer =
    result?.kind === 'converted'
      ? { ...result, state: Buffer.from(result.state).toString('base64') }
      : result

  const markdown = 'markdown' in input ? logMarkdown(parts) : undefined

  const reply = {
    ...answer,
    markdown,
    version: __CONVERTER_VERSION__,
  }
  process.stdout.write(JSON.stringify(reply))
}

process.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk))
process.stdin.on('end', convertInput)
