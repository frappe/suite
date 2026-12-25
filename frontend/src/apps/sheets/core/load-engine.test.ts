import init from '@ironcalc/wasm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@ironcalc/wasm', () => ({ default: vi.fn(async () => ({})) }))
vi.mock('@ironcalc/wasm/wasm_bg.wasm?gzipped-url', () => ({ default: '/engine.bin' }))

beforeEach(() => vi.resetModules())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(init).mockClear()
})

it('loads the plain engine in a browser that cannot unpack the small one', async () => {
  const fetcher = vi.fn(async () => new Response('packed'))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('DecompressionStream', undefined)
  const { loadEngine } = await import('./load-engine')

  await loadEngine()

  expect(fetcher).not.toHaveBeenCalled()
  expect(init).toHaveBeenCalledWith()
})

it('downloads the engine once, and again after a failed download', async () => {
  const fetcher = vi.fn(async () => new Response('packed'))
  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  const { loadEngine } = await import('./load-engine')

  await expect(loadEngine()).rejects.toThrow('503')
  await Promise.all([loadEngine(), loadEngine()])
  await loadEngine()

  expect(fetcher).toHaveBeenCalledTimes(2)
})
