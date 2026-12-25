import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, type App } from 'vue'

import { defineLazyPart } from './lazyPart'

let app: App | undefined
afterEach(() => {
  app?.unmount()
  vi.restoreAllMocks()
})

it('offers a reload when a part cannot load, and loads it when it is next opened', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const load = vi
    .fn(async () => ({ render: () => 'editor' }))
    .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
  const Part = defineLazyPart(load)
  const open = () => {
    app?.unmount()
    const root = document.createElement('div')
    app = createApp({ render: () => h(Part) })
    app.config.errorHandler = () => {}
    app.mount(root)
    return root
  }

  const failed = open()
  await vi.waitFor(() => expect(failed.querySelector('[role="alert"] button')).not.toBeNull())
  expect(failed.querySelector('button')?.textContent).toContain('Reload')

  const opened = open()
  await vi.waitFor(() => expect(opened.textContent).toBe('editor'))
})
