import { gzipSync } from 'node:zlib'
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

it('unpacks the small engine, and takes the plain one if that does not start', async () => {
  vi.stubGlobal('fetch', async () => new Response(gzipSync('engine bytes')))
  let unpacked: string | undefined
  vi.mocked(init).mockImplementationOnce(async (source) => {
    // SAFETY: loadEngine hands init a Response under this name.
    const { module_or_path } = source as { module_or_path: Response }
    expect(module_or_path.headers.get('Content-Type')).toBe('application/wasm')
    unpacked = await module_or_path.text()
    throw new Error('streaming is broken here')
  })
  const { loadEngine } = await import('./load-engine')

  await loadEngine()

  expect(unpacked).toBe('engine bytes')
  expect(init).toHaveBeenLastCalledWith()
})

it('takes the plain engine when the small one is missing', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
  const { loadEngine } = await import('./load-engine')

  await loadEngine()

  expect(init).toHaveBeenCalledExactlyOnceWith()
})

it('downloads the engine once, and again after neither one could be fetched', async () => {
  const fetcher = vi.fn(async () => new Response(gzipSync('engine bytes')))
  fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  vi.mocked(init).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  vi.stubGlobal('fetch', fetcher)
  const { loadEngine } = await import('./load-engine')

  await expect(loadEngine()).rejects.toThrow('Failed to fetch')
  await Promise.all([loadEngine(), loadEngine()])
  await loadEngine()

  expect(fetcher).toHaveBeenCalledTimes(2)
})
