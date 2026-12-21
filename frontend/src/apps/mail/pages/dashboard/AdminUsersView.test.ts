import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { api, client } from '@/api'

import AdminUsersView from './AdminUsersView.vue'

vi.mock('@/apps/mail/utils/addOnArrival', () => ({ useAddOnArrival: vi.fn() }))
vi.mock('@/apps/mail/utils', () => ({ raiseToast: vi.fn() }))
vi.mock('@/platform/dashboard', () => ({
  DashboardLayout: defineComponent({
    template: '<main><slot name="actions" /><slot /></main>',
  }),
}))
vi.mock('frappe-ui', () => ({
  Alert: defineComponent({
    props: ['title', 'description'],
    template: '<div role="alert">{{ title }} {{ description }}<slot name="actions" /></div>',
  }),
  Dialog: defineComponent({ template: '<template />' }),
  FormControl: defineComponent({ template: '<input />' }),
  ErrorMessage: defineComponent({
    props: ['message'],
    template: '<p>{{ message }}</p>',
  }),
  Button: defineComponent({
    props: ['label'],
    template: '<button>{{ label }}</button>',
  }),
}))

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const adminScenario = vi.hoisted(() => ({ enabled: false, secondEnabled: false }))

const requests = vi.hoisted(() => fromPartial<string[]>([]))
vi.hoisted(() => {
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input)
    requests.push(url)
    if (url.includes('get_account_requests') || url.includes('admin/invites'))
      return new Response(
        JSON.stringify({
          message: {
            items: [
              {
                name: 'request-aisha',
                account: 'aisha@frappe.io',
                is_admin: 0,
                backup_email: null,
                invited_by: 'admin@frappe.io',
                is_verified: 0,
                status: 'Setup failed',
              },
            ],
            total: 1,
          },
        }),
      )
    return new Response(
      JSON.stringify({
        data: [
          ...(adminScenario.enabled
            ? [
                {
                  name: 'admin@frappe.io',
                  email: 'admin@frappe.io',
                  full_name: 'Admin',
                  user_image: null,
                  is_admin: true,
                  is_guest: false,
                  enabled: true,
                  account: null,
                  setup_status: 'Active',
                  must_change_password: false,
                },
                {
                  name: 'second@frappe.io',
                  email: 'second@frappe.io',
                  full_name: 'Second admin',
                  user_image: null,
                  is_admin: true,
                  is_guest: false,
                  enabled: adminScenario.secondEnabled,
                  account: null,
                  setup_status: 'Active',
                  must_change_password: false,
                },
              ]
            : []),
          {
            name: 'aisha@frappe.io',
            email: 'aisha@frappe.io',
            full_name: 'Aisha Khan',
            user_image: null,
            is_admin: false,
            is_guest: false,
            enabled: false,
            account: 'aisha@frappe.io',
            setup_status: 'Setup failed',
            must_change_password: false,
          },
          {
            name: 'maya@frappe.io',
            email: 'maya@frappe.io',
            full_name: 'Maya',
            user_image: null,
            is_admin: false,
            is_guest: false,
            enabled: true,
            account: 'maya@frappe.io',
            setup_status: 'Active',
            must_change_password: false,
          },
        ],
      }),
    )
  }
})
vi.mock('@/apps/mail/pages/dashboard/InvitesView.vue', () => ({
  __esModule: true,
  default: defineComponent({
    setup(_, { expose }) {
      expose({ reloadInvites: vi.fn() })
    },
    template: '<div data-test="invitations"><slot name="lead" />Invitation list</div>',
  }),
}))
vi.mock('@/apps/mail/components/Modals/AddAccountModal.vue', () => ({
  __esModule: true,
  default: defineComponent({
    props: ['modelValue'],
    emits: ['reload'],
    template: `<div v-if="modelValue">
      <button @click="$emit('reload', true)">Finish inviting</button>
      <button @click="$emit('reload', false)">Finish creating</button></div>`,
  }),
}))

const apps: ReturnType<typeof createApp>[] = []
let router = makeRouter()
function makeRouter() {
  const page = { render: () => null }
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/admin/users', component: page },
      { path: '/admin/users/invitations', component: page },
    ],
  })
}
async function install(app: ReturnType<typeof createApp>) {
  router = makeRouter()
  await router.push('/admin/users')
  app.use(router)
}
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  adminScenario.enabled = false
  adminScenario.secondEnabled = false
})
function tabs() {
  return h('nav', [
    h('button', { onClick: () => router.push('/admin/users') }, 'Users'),
    h('button', { onClick: () => router.push('/admin/users/invitations') }, 'Invitations'),
  ])
}
async function mount() {
  const element = document.createElement('div')
  document.body.append(element)
  const app = createApp({
    render: () =>
      h(
        AdminUsersView,
        {},
        { tabs, users: () => [tabs(), h('div', { 'data-test': 'users' }, 'User list')] },
      ),
  })
  apps.push(app)
  await install(app)
  app.mount(element)
  return element
}
async function click(element: HTMLElement, label: string) {
  const button = Array.from(element.querySelectorAll('button')).find(
    (button) => button.textContent === label,
  )
  expect(button).toBeDefined()
  button!.click()
  await new Promise((resolve) => setTimeout(resolve))
  await nextTick()
  await nextTick()
}

describe('Admin Users', () => {
  it.each([
    { secondEnabled: false, warns: true },
    { secondEnabled: true, warns: false },
  ])(
    'warns about a single active Admin with members present (second active: $secondEnabled)',
    async ({ secondEnabled, warns }) => {
      adminScenario.enabled = true
      adminScenario.secondEnabled = secondEnabled
      await client.query(api.suite.users.list)
      const element = await mount()
      await nextTick()
      expect(element.textContent?.includes('Only one active admin')).toBe(warns)
    },
  )

  it('lets Suite composition supply the user directory while retaining invitations', async () => {
    const element = document.createElement('div')
    document.body.append(element)
    const app = createApp({
      render: () =>
        h(
          AdminUsersView,
          {},
          { tabs, users: () => [tabs(), h('section', 'Preserved Suite identities')] },
        ),
    })
    apps.push(app)
    await install(app)
    app.mount(element)
    expect(element.textContent).toContain('Preserved Suite identities')
    expect(element.querySelector('[data-test="users"]')).toBeNull()
    await click(element, 'Invitations')
    expect(element.querySelector('[data-test="invitations"]')).not.toBeNull()
    expect(element.textContent).not.toContain('Preserved Suite identities')
  })

  it('opens the user list by default', async () => {
    const element = await mount()
    expect(element.querySelector('[data-test="users"]')).not.toBeNull()
    expect(element.querySelector('[data-test="invitations"]')).toBeNull()
  })

  it('shows invitations without leaving Users, with the switch back in its filter row', async () => {
    const element = await mount()
    await click(element, 'Invitations')
    expect(element.querySelector('[data-test="invitations"]')).not.toBeNull()
    expect(element.querySelector('[data-test="users"]')).toBeNull()
    expect(element.querySelector('[data-test="invitations"] nav')?.textContent).toContain('Users')
    await click(element, 'Users')
    expect(element.querySelector('[data-test="users"]')).not.toBeNull()
  })

  it('opens invitations after inviting a user', async () => {
    const element = await mount()
    await click(element, 'Add user')
    await click(element, 'Finish inviting')
    expect(element.querySelector('[data-test="invitations"]')).not.toBeNull()
  })

  it('stays on users after creating one directly, set up or not', async () => {
    const element = await mount()
    await click(element, 'Invitations')
    await click(element, 'Add user')
    requests.length = 0
    await click(element, 'Finish creating')
    expect(element.querySelector('[data-test="users"]')).not.toBeNull()
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0))
  })

  it('offers Retry and Remove for a direct creation that failed', async () => {
    const element = await mount()
    await vi.waitFor(() =>
      expect(element.querySelector('[role="alert"]')?.textContent).toContain('Retry'),
    )
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Remove')
    expect(element.querySelector('[role="alert"]')?.textContent).not.toContain('Review account')
  })

  it('puts Mail setup failure alerts in the Users tab, not Invitations', async () => {
    const element = await mount()
    await vi.waitFor(() =>
      expect(element.querySelector('[role="alert"]')?.textContent).toContain(
        'Mail account setup failed',
      ),
    )
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('aisha@frappe.io')
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Aisha Khan')
    expect(element.querySelector('[role="alert"]')?.textContent).not.toContain('Maya')
    await click(element, 'Invitations')
    expect(element.querySelector('[role="alert"]')).toBeNull()
  })
})
