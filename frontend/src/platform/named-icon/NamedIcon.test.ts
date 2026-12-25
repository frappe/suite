import { afterEach, expect, it, vi } from 'vitest'
import type { App } from 'vue'

const sprite = vi.hoisted(() => ({ installs: 0, reachable: true }))
vi.mock('./spritePlugin', () => ({
  get spritePlugin() {
    if (!sprite.reachable) throw new Error('offline')
    return { install: () => void sprite.installs++ }
  },
}))

const apps: App[] = []
afterEach(() => apps.splice(0).forEach((app) => app.unmount()))

async function show(...names: string[]) {
  const { createApp, h } = await import('vue')
  const { NamedIcon } = await import('./index')
  const root = document.createElement('div')
  const app = createApp({ render: () => names.map((name) => h(NamedIcon, { name })) })
  apps.push(app)
  app.mount(root)
  await vi.dynamicImportSettled()
  return root
}

it('draws the icons the app names without the sprite of every icon', async () => {
  const root = await show('inbox', 'star')

  expect(root.querySelectorAll('svg path, svg polyline, svg polygon').length).toBeGreaterThan(1)
  expect(sprite.installs).toBe(0)
})

it('fetches the sprite once for icons a user chose', async () => {
  const root = await show('rocket', 'palette')

  const uses = [...root.querySelectorAll('use')].map((use) => use.getAttribute('href'))
  expect(uses).toEqual(['#rocket', '#palette'])
  await vi.waitFor(() => expect(sprite.installs).toBe(1))
})

it('draws a folder while the sprite cannot be fetched, and the icon once it can', async () => {
  vi.resetModules()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sprite.reachable = false
  const root = await show('rocket')

  await vi.waitFor(() => expect(root.querySelector('svg path')).not.toBeNull())
  expect(root.querySelector('use')).toBeNull()

  sprite.reachable = true
  await show('palette')
  await vi.waitFor(() => expect(root.querySelector('use')?.getAttribute('href')).toBe('#rocket'))
})
