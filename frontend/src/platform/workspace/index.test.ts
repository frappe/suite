import { afterEach, describe, expect, it, vi } from 'vitest'

async function load() {
  vi.resetModules()
  return await import('./index')
}

afterEach(() => {
  delete window.suite_workspace_name
  delete window.suite_allow_public_links
  vi.unstubAllGlobals()
})

describe('workspace', () => {
  it('starts from the name and public links setting the server page booted, without asking the site', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    window.suite_workspace_name = '  Northwind Labs '
    window.suite_allow_public_links = false

    const { useWorkspace } = await load()

    expect(useWorkspace().workspaceName.value).toBe('Northwind Labs')
    expect(useWorkspace().allowPublicLinks.value).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })

  it('tells every reader about a rename or a public links change at once', async () => {
    window.suite_workspace_name = 'Northwind'
    const { useWorkspace } = await load()
    const reader = useWorkspace().workspaceName
    const links = useWorkspace().allowPublicLinks
    expect(links.value).toBe(true)

    useWorkspace().setWorkspace({ workspace_name: ' Acme ', workspace_logo: '' })
    expect(reader.value).toBe('Acme')
    expect(links.value).toBe(true)

    useWorkspace().setWorkspace({
      workspace_name: 'Acme',
      workspace_logo: '',
      allow_public_links: false,
    })
    expect(links.value).toBe(false)
  })
})
