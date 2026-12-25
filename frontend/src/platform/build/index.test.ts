import { beforeEach, describe, expect, it, vi } from 'vitest'

const toastInfo = vi.fn()
vi.mock('frappe-ui', () => ({ toast: { info: toastInfo } }))
vi.mock('@/platform/translation', () => ({
  translate: (text: string, replace: string[] = []) => text.replace('{0}', replace[0]),
}))

function fakeFetch(headers: Record<string, string>) {
  return vi.fn(async () => new Response('{}', { headers }))
}

async function tabOnBuild(build: string, serverHeaders: Record<string, string>) {
  vi.resetModules()
  vi.stubGlobal('__SUITE_BUILD__', build)
  vi.stubEnv('DEV', false)
  vi.stubGlobal('fetch', fakeFetch(serverHeaders))
  const buildModule = await import('./index')
  buildModule.watchBuild()
  await window.fetch('/api/method/ping')
  return buildModule
}

describe('build watcher', () => {
  beforeEach(() => toastInfo.mockClear())

  it('offers a reload once when the server runs a newer build', async () => {
    await tabOnBuild('200', { 'X-Suite-Build': '100' })
    expect(toastInfo).not.toHaveBeenCalled()

    await tabOnBuild('100', { 'X-Suite-Build': '200' })
    await window.fetch('/api/method/ping')
    expect(toastInfo).toHaveBeenCalledOnce()
    expect(toastInfo.mock.calls[0][1].action.label).toBe('Reload')
  })

  it('turns a product read-only below its minimum build and says why', async () => {
    const tab = await tabOnBuild('100', {
      'X-Suite-Build': '200',
      'X-Suite-Min-Builds': JSON.stringify({ writer: '150' }),
    })

    expect(tab.belowMinBuild('writer')).toBe(true)
    expect(tab.belowMinBuild('slides')).toBe(false)
    expect(toastInfo.mock.calls.at(-1)![1].description).toBe('Reload to keep editing in Writer')
  })

  it('names a product paused after the banner showed for another', async () => {
    const tab = await tabOnBuild('100', {
      'X-Suite-Min-Builds': JSON.stringify({ writer: '150' }),
    })
    vi.stubGlobal('fetch', fakeFetch({ 'X-Suite-Min-Builds': JSON.stringify({ slides: '150' }) }))
    tab.watchBuild()
    await window.fetch('/api/method/ping')

    expect(toastInfo.mock.calls.at(-1)![1].description).toBe('Reload to keep editing in Slides')
  })

  it('offers a reload when a chunk fails to load, and leaves the failure to its importer', async () => {
    await tabOnBuild('100', {})
    const failed = new Event('vite:preloadError', { cancelable: true })
    window.dispatchEvent(failed)

    expect(failed.defaultPrevented).toBe(false)
    await vi.waitFor(() => expect(toastInfo).toHaveBeenCalled())
    expect(toastInfo.mock.calls.at(-1)![1].action.label).toBe('Reload')
  })

  it('does not claim a newer version for a failure its importer handles', async () => {
    await tabOnBuild('100', {})
    const { handleLoadFailure } = await import('@/platform/load-failure/handled')
    const payload = new TypeError('Failed to fetch dynamically imported module')
    window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload }))
    await Promise.reject(payload).catch(handleLoadFailure)
    await new Promise((resolve) => setTimeout(resolve))

    expect(toastInfo).not.toHaveBeenCalled()
  })

  it('ignores the build headers of another origin', async () => {
    const tab = await tabOnBuild('100', {})
    const crossOriginHeaders = {
      'X-Suite-Build': '200',
      'X-Suite-Min-Builds': JSON.stringify({ writer: '150' }),
    }
    vi.stubGlobal('fetch', fakeFetch(crossOriginHeaders))
    tab.watchBuild()
    await window.fetch('https://cdn.example.com/script.js')

    expect(tab.belowMinBuild('writer')).toBe(false)
    expect(toastInfo).not.toHaveBeenCalled()
  })

  it('keeps answering requests when the minimum builds header is malformed', async () => {
    const tab = await tabOnBuild('100', { 'X-Suite-Min-Builds': '{not json' })

    expect(tab.belowMinBuild('writer')).toBe(false)
    await expect(window.fetch('/api/method/ping')).resolves.toBeInstanceOf(Response)
  })
})
