import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'

import GetStarted from '@/composition/home/GetStarted.vue'

interface Domain {
  id: string
  name: string
  is_verified: boolean
}

interface Person {
  kind: 'user'
  name: string
}

interface ServerState {
  admin: boolean
  cloud: boolean
  jmap: boolean
  avatar: string | null
  hidden: boolean
  domains: Domain[]
  invitations: number
  people: Person[]
  imports: string[]
  logo: string
  update: ReturnType<typeof vi.fn>
  settings: ReturnType<typeof vi.fn>
}

const server = vi.hoisted<ServerState>(() => ({
  admin: true,
  cloud: true,
  jmap: true,
  avatar: null,
  hidden: false,
  domains: [],
  invitations: 0,
  people: [],
  imports: [],
  logo: '',
  update: vi.fn(),
  settings: vi.fn(),
}))

vi.mock('@/api', async () => {
  const { reactive } = await import('vue')
  const data = new Map<string, (input: unknown) => unknown>([
    [
      'onboarding_get',
      () => ({
        has_mail_directory: server.cloud,
        domains: server.domains.filter((d) => d.is_verified).map((d) => d.name),
        supplied_domain: server.domains.find((d) => d.is_verified)?.name ?? null,
      }),
    ],
    ['get_domains', () => ({ items: server.domains, total: server.domains.length })],
    ['get_account_requests', () => ({ items: [], total: server.invitations })],
    [
      'people_get',
      () => ({
        rows: [
          { kind: 'user', name: 'me' },
          { kind: 'user', name: 'Administrator' },
          ...server.people,
        ],
      }),
    ],
    [
      'get_provider_import_history',
      (input) => {
        const asked = input && typeof input === 'object' && 'status' in input ? input.status : null
        return {
          items: [],
          total: server.imports.filter((status) => !asked || status === asked).length,
        }
      },
    ],
  ])
  return {
    api: (await import('@/composition/api')).api,
    useQuery: (reference: { id: string }, params?: () => unknown) => {
      const enabled = typeof params !== 'function' || params() !== false
      return reactive({
        status: enabled ? 'success' : 'pending',
        data: enabled ? data.get(reference.id)?.(params?.()) : undefined,
        refetch: vi.fn(),
      })
    },
    useMutation: () => reactive({ isPending: false, error: null, run: server.update }),
  }
})
vi.mock('@/platform/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform/session')>()
  return {
    ...original,
    useSession: () => ({
      ...original.useSession(),
      user: ref({ id: 'me', avatar: server.avatar, get_started_hidden: server.hidden }),
      capabilities: ref({ suiteAdmin: server.admin, jmap: server.jmap, systemManager: false }),
    }),
  }
})
vi.mock('@/platform/workspace', () => ({
  useWorkspace: () => ({ workspaceName: ref('Acme'), workspaceLogo: ref(server.logo) }),
}))
vi.mock('@/platform/settings', () => ({ openSettings: server.settings }))
const phone = vi.hoisted(() => ({ isMobile: { value: false } }))
vi.mock('@/shell/useIsMobile', () => phone)

const cleanups: (() => void)[] = []
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  Object.assign(server, {
    admin: true,
    cloud: true,
    jmap: true,
    avatar: null,
    hidden: false,
    domains: [],
    invitations: 0,
    people: [],
    imports: [],
    logo: '',
  })
  server.update.mockReset()
  server.settings.mockReset()
  phone.isMobile.value = false
})

describe('Get started on Home', () => {
  it('gives a Suite Cloud Admin the workspace tasks, ticked from what the workspace has', () => {
    server.domains = [
      { id: 'd1', name: 'acme.frappe.space', is_verified: true },
      { id: 'd2', name: 'acme.com', is_verified: false },
    ]
    server.invitations = 2
    server.imports = ['Failed', 'In Progress']
    server.logo = '/files/logo.png'
    const root = mount()

    expect(titles(root)).toEqual([
      'Finish connecting acme.com',
      'Invite your team (done)',
      'Bring your old mail',
      'Add your logo (done)',
    ])
    expect(root.textContent).toContain('2 of 4 done')
  })

  it('leaves the domain out on a self-hosted site and counts the team from accounts', () => {
    server.cloud = false
    server.people = [{ kind: 'user', name: 'ana' }]
    const root = mount()

    expect(titles(root)).toEqual([
      'Invite your team (done)',
      'Bring your old mail',
      'Add your logo',
    ])
  })

  it('gives someone who joined only their own tasks', () => {
    server.admin = false
    server.avatar = '/files/me.png'
    server.imports = ['Failed', 'Completed']
    const root = mount()

    expect(titles(root)).toEqual(['Add a profile photo (done)', 'Bring your old mail (done)'])
    expect(root.textContent).toContain("You're all set")
  })

  it('opens the profile in Settings for the photo task', async () => {
    server.admin = false
    const root = mount()
    task(root, 'Add a profile photo').click()
    expect(server.settings).toHaveBeenCalledWith('account.profile')
  })

  it('opens the mail import itself in Settings for the old mail task', async () => {
    server.admin = false
    const root = mount()
    task(root, 'Bring your old mail').click()
    expect(server.settings).toHaveBeenCalledWith('account.import-export', 'import')
  })

  it('leaves the old mail task out on a phone', () => {
    server.admin = false
    phone.isMobile.value = true
    const root = mount()
    expect(titles(root)).toEqual(['Add a profile photo'])
  })

  it('stays hidden for the person once they hide it', async () => {
    server.update.mockResolvedValue({})
    const root = mount()
    button(root, 'Hide').click()
    await nextTick()

    expect(server.update).toHaveBeenCalledWith({ get_started_hidden: true })
    expect(root.querySelector('section')).toBeNull()

    server.hidden = true
    expect(mount().querySelector('section')).toBeNull()
  })
})

function mount(): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(GetStarted)
  app.mount(root)
  cleanups.push(() => {
    app.unmount()
    root.remove()
  })
  return root
}
function titles(root: HTMLElement): string[] {
  return [...root.querySelectorAll('li button > span:nth-child(2) > span:first-child')].map(
    (title) => title.textContent!.replace(/\s+/g, ' ').trim(),
  )
}
function task(root: HTMLElement, title: string): HTMLButtonElement {
  return [...root.querySelectorAll<HTMLButtonElement>('li button')].find((b) =>
    b.textContent?.includes(title),
  )!
}
function button(root: HTMLElement, label: string): HTMLButtonElement {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.textContent?.trim() || b.getAttribute('label')) === label,
  )!
}
