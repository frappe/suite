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

  it('refreshes the workspace setting from the server even after a server boot', async () => {
    window.suite_workspace_name = 'Northwind'
    window.suite_allow_public_links = true
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                is_onboarded: true,
                can_onboard: true,
                workspace_name: 'Northwind',
                workspace_logo: '',
                allow_public_links: false,
                first_day_of_the_week: 'Sunday',
              },
            }),
          ),
      ),
    )

    const { useWorkspace } = await load()
    const workspace = useWorkspace()
    expect(workspace.allowPublicLinks.value).toBe(true)

    await workspace.refreshWorkspace()
    expect(workspace.allowPublicLinks.value).toBe(false)
  })
})
