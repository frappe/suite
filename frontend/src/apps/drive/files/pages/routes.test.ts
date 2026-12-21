import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { routes } from './routes'

vi.mock('./FilesPage.vue', () => ({ default: { render: () => null } }))

afterEach(() => vi.unstubAllGlobals())

async function land(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/drive', children: routes }],
  })
  await router.push(path)
  return router.currentRoute.value.fullPath
}

describe('Opening Drive', () => {
  it('lands a Suite Guest invited without My files on Shared with me', async () => {
    vi.stubGlobal('drive_roots', { personal: null, organization: null })
    expect(await land('/drive')).toBe('/drive/shared-with-me')
    expect(await land('/drive/organization')).toBe('/drive/shared-with-me')
    expect(await land('/drive/trash')).toBe('/drive/shared-with-me')
  })

  it('sends a Suite Guest with My files from Organization files and its Trash to their own', async () => {
    vi.stubGlobal('drive_roots', {
      personal: { node: 'mine', title: 'My files' },
      organization: null,
    })
    expect(await land('/drive/organization')).toBe('/drive')
    expect(await land('/drive/trash?root=organization')).toBe('/drive/trash')
    expect(await land('/drive/trash')).toBe('/drive/trash')
  })

  it('lands everyone else on My files', async () => {
    vi.stubGlobal('drive_roots', {
      personal: { node: 'mine', title: 'My files' },
      organization: null,
    })
    expect(await land('/drive')).toBe('/drive')
  })
})
