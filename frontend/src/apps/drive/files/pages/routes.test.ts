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
  return router.currentRoute.value.name
}

describe('Opening Drive', () => {
  it('lands a Suite Guest invited without My files on Shared with me', async () => {
    vi.stubGlobal('drive_roots', { personal: null, organization: null })
    expect(await land('/drive')).toBe('files-shared-with-me')
  })

  it('lands everyone else on My files', async () => {
    vi.stubGlobal('drive_roots', {
      personal: { node: 'mine', title: 'My files' },
      organization: null,
    })
    expect(await land('/drive')).toBe('files')
  })
})
