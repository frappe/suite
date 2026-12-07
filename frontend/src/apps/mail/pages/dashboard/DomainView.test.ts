import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { translate } from '@/platform/translation'

import DomainView from './DomainView.vue'

const server = vi.hoisted(() => ({ domain: '', hosted: false }))
vi.hoisted(() => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        message: {
          id: server.domain,
          name: server.domain,
          description: '',
          status: 'Active',
          is_enabled: true,
          catch_all_address: '',
          sub_addressing: true,
          allow_relaying: false,
          is_verified: true,
          is_hosted: server.hosted,
          last_verified_at: null,
          created_at: null,
          dns_record_groups: [],
          dns_records: [],
        },
      }),
    )
})

const stub = vi.hoisted(() => ({ template: '<i />' }))
vi.mock('@/apps/mail/utils', () => ({
  downloadUrlAsFile: vi.fn(),
  raiseError: vi.fn(),
  raiseToast: vi.fn(),
}))
vi.mock('@/platform/dashboard', () => ({
  DashboardLayout: defineComponent({
    props: ['loading'],
    template: '<div><slot v-if="!loading" /></div>',
  }),
  DashboardList: defineComponent(stub),
  DashboardSkeletonText: defineComponent(stub),
}))
vi.mock('@/apps/mail/components/DashboardDetailHeader.vue', () => ({
  default: defineComponent({
    template: '<header><p><slot name="meta" /></p><slot name="actions" /></header>',
  }),
}))
vi.mock('@/apps/mail/components/DNSRecords.vue', () => ({ default: defineComponent(stub) }))
vi.mock('@/apps/mail/components/Modals/EditDomainModal.vue', () => ({
  default: defineComponent(stub),
}))
vi.mock('frappe-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('frappe-ui')>()),
  Button: defineComponent({ props: ['label'], template: '<button>{{ label }}</button>' }),
  Dropdown: defineComponent({
    props: ['button'],
    template: `<button>{{ button.label ?? $attrs['aria-label'] }}</button>`,
  }),
  Tooltip: defineComponent({ template: '<span><slot /></span>' }),
  dialog: vi.fn(),
  usePageMeta: vi.fn(),
}))

const apps: ReturnType<typeof createApp>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
})

async function mount(domain: string, hosted: boolean) {
  Object.assign(server, { domain, hosted })
  const element = document.createElement('div')
  document.body.append(element)
  const app = createApp({ render: () => h(DomainView, { domainId: domain }) })
  app.config.globalProperties.__ = translate
  apps.push(app)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => null } }],
  })
  await router.push('/')
  app.use(router)
  app.mount(element)
  await vi.waitFor(() => expect(element.querySelector('header')).not.toBeNull())
  return element
}
const actions = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('header button')).map((button) => button.textContent)

describe('Domain', () => {
  it('offers to edit, disable and delete a domain the site added', async () => {
    const element = await mount('acme.example', false)
    expect(actions(element)).toEqual(['Edit', 'Verify DNS', 'Export DNS', 'More'])
    expect(element.querySelector('header p')?.textContent).not.toContain('Set up for you')
  })

  it('offers no change to a hosted domain, and says that it is set up for the site', async () => {
    const element = await mount('acme.frappe.example', true)
    expect(actions(element)).toEqual(['Verify DNS', 'Export DNS'])
    expect(element.querySelector('header p')?.textContent).toContain('Set up for you')
  })
})
