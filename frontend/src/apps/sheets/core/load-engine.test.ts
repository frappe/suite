import init from '@ironcalc/wasm'
import { afterEach, expect, it, vi } from 'vitest'

import { loadEngine } from './load-engine'

vi.mock('@ironcalc/wasm', () => ({ default: vi.fn() }))
vi.mock('@ironcalc/wasm/wasm_bg.wasm?gzipped-url', () => ({ default: '/engine.bin' }))

afterEach(() => vi.unstubAllGlobals())

it('loads the plain engine in a browser that cannot unpack the small one', async () => {
  const fetcher = vi.fn(async () => new Response('packed'))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('DecompressionStream', undefined)

  await loadEngine()

  expect(fetcher).not.toHaveBeenCalled()
  expect(init).toHaveBeenCalledWith()
})
