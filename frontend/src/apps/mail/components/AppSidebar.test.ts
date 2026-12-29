import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import AppSidebar from '@/apps/mail/components/AppSidebar.vue'
import { rememberUnified } from '@/apps/mail/utils/unifiedFolders'

const held = vi.hoisted(() => ({ undoHolds: 0, goingOut: 0, stuck: 0, scheduled: 0 }))

vi.mock('@/api', async (importOriginal) => {
  const { shallowReactive } = await import('vue')
  return {
    ...(await importOriginal<typeof import('@/api')>()),
    useQuery: (_query: unknown, input: () => Record<string, unknown> | false) => {
      const answer = () => {
        const asked = input()
        const waiting = held.stuck + held.scheduled
        return (
          asked && {
            total: asked.waiting_only ? waiting : waiting + held.undoHolds + held.goingOut,
          }
        )
      }
      const query = shallowReactive({
        data: answer(),
        refetch: async () => {
          query.data = answer()
        },
      })
      return query
    },
  }
})
vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passThrough = defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return {
    toast: {},
    Button: passThrough,
    Dropdown: defineComponent({ setup: () => () => null }),
    Tooltip: passThrough,
    SidebarSection: passThrough,
    SidebarItem: defineComponent({
      props: { label: String, onClick: Function, route: [String, Object] },
      setup:
        (props, { slots }) =>
        () =>
          h(
            'button',
            {
              'data-row': props.label,
              'data-to': typeof props.route === 'string' ? props.route : undefined,
              onClick: props.onClick,
            },
            slots.suffix?.(),
          ),
    }),
  }
})
vi.mock('@/platform/area-sidebar', async () => {
  const { defineComponent, h } = await import('vue')
  const passThrough = defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return { AreaSidebar: passThrough, AreaSidebarFooter: passThrough, AccountSwitcher: passThrough }
})
vi.mock('@/apps/mail/components/Modals/FolderModal.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/apps/mail/components/QuotaBar.vue', () => ({ default: { render: () => null } }))
const drag = vi.hoisted(() => ({ dragging: false, drop: vi.fn() }))
vi.mock('@/apps/mail/composables/useThreadDrag', async () => {
  const { ref } = await import('vue')
  return {
    useThreadDrag: () => ({
      isDragging: ref(drag.dragging),
      overMailbox: ref(''),
      filedIn: ref(['m1']),
      drop: drag.drop,
    }),
  }
})
vi.mock('@/apps/mail/router', () => ({ default: {} }))
vi.mock('@/apps/mail/utils/composables', async (importOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await importOriginal<typeof import('@/apps/mail/utils/composables')>()),
    useAccountSwitch: () => ({ switchAccount: () => {}, switchToAll: () => {} }),
    useScreenSize: () => ({ isMobile: ref(false) }),
  }
})
interface ShownRoute {
  name: string
  params: { accountId?: string; mailbox?: string; folder?: string; threadID?: string }
  query: Record<string, string>
  meta: { isDashboard?: boolean }
}
const current = vi.hoisted(() => {
  const route: ShownRoute = {
    name: 'mail-mailbox',
    params: { mailbox: 'inbox' },
    query: {},
    meta: {},
  }
  return { route }
})
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => current.route,
  useRouter: () => ({ push: () => {} }),
}))
const subscription = vi.hoisted(() => ({ subscribed: true, jmap: true, accountId: 'acc' }))
vi.mock('@/apps/mail/stores/user', async (importOriginal) => {
  const folder = (id: string, name: string, role: string | null) => ({
    id,
    name,
    _name: name,
    role,
    get subscribed() {
      return subscription.subscribed
    },
    unread_threads: 0,
  })
  return {
    ...(await importOriginal<typeof import('@/apps/mail/stores/user')>()),
    userStore: () => ({
      get accountId() {
        return subscription.accountId
      },
      mailboxIds: {},
      mailboxes: {
        data: [
          folder('m1', 'Inbox', 'inbox'),
          folder('m2', 'Sent', 'sent'),
          folder('m3', 'Archive', 'archive'),
          folder('m4', 'Trash', 'trash'),
          folder('m5', 'Receipts', null),
        ],
      },
      unifiedFolders: {
        data: [{ slug: 'clients', name: 'Clients', role: null, color: null, unread_threads: 0 }],
      },
      userResource: {
        data: {
          accounts: [{ id: 'acc' }, { id: 'other' }],
          get is_jmap_configured() {
            return subscription.jmap
          },
        },
      },
    }),
  }
})
vi.stubGlobal('__', (text: string) => text)

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  vi.useRealTimers()
})
beforeEach(() => {
  subscription.subscribed = true
  subscription.jmap = true
  subscription.accountId = 'acc'
  current.route = { name: 'mail-mailbox', params: { mailbox: 'inbox' }, query: {}, meta: {} }
  localStorage.clear()
  Object.assign(held, { undoHolds: 0, goingOut: 0, stuck: 0, scheduled: 0 })
})

async function mount() {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ setup: () => () => h(AppSidebar) })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(root)
  await nextTick()
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const row = (label: string) => root.querySelector<HTMLElement>(`[data-row="${label}"]`)
  const labels = () =>
    [...root.querySelectorAll<HTMLElement>('[data-row]')].map((item) => item.dataset.row)
  const openMore = async () => {
    row('More')!.click()
    await nextTick()
  }
  return { row, labels, openMore }
}

describe('where the sidebar puts Outbox', () => {
  it.each([
    ['held for Undo send', 'undoHolds'],
    ['going out straight away', 'goingOut'],
  ] as const)('leaves it under More while a mail is only %s', async (_state, kind) => {
    held[kind] = 1

    const sidebar = await mount()
    expect(sidebar.row('Outbox')).toBeNull()

    await sidebar.openMore()
    const labels = sidebar.labels()
    expect(labels.indexOf('Outbox')).toBeGreaterThan(labels.indexOf('More'))
    expect(sidebar.row('Outbox')!.textContent).toBe('')
  })

  it('leads with it and counts only the scheduled sends', async () => {
    held.undoHolds = 1
    held.scheduled = 2

    const sidebar = await mount()
    const labels = sidebar.labels()
    expect(labels).toContain('Outbox')
    expect(labels.indexOf('Outbox')).toBeLessThan(labels.indexOf('More'))
    expect(sidebar.row('Outbox')!.textContent).toBe('2')
  })

  it('leads with it while a released mail is stuck retrying', async () => {
    held.goingOut = 1
    held.stuck = 1

    const sidebar = await mount()
    const labels = sidebar.labels()
    expect(labels.indexOf('Outbox')).toBeLessThan(labels.indexOf('More'))
    expect(sidebar.row('Outbox')!.textContent).toBe('1')
  })

  it('brings it out when a mail gets stuck after the sidebar had nothing waiting', async () => {
    vi.useFakeTimers()
    held.goingOut = 1
    const sidebar = await mount()
    expect(sidebar.row('Outbox')).toBeNull()

    held.goingOut = 0
    held.stuck = 1
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sidebar.row('Outbox')!.textContent).toBe('1')
  })
})

describe('sidebar rows on a touch screen', () => {
  it('keep their height and take the hit area that yields to the rows beside them', async () => {
    const sidebar = await mount()
    const labels = sidebar.labels()
    expect(labels).toEqual(expect.arrayContaining(['Starred', 'More']))
    await sidebar.openMore()
    const rows = sidebar.labels().map((label) => sidebar.row(label!)!)
    expect(rows.length).toBeGreaterThan(labels.length)

    for (const row of rows) {
      expect(row.classList).toContain('touch-target-row')
      expect(row.className).not.toMatch(/pointer:coarse\)\]:!h-/)
      expect(row.parentElement!.classList).toContain('isolate')
    }
  })
})

describe('the folders an account lists', () => {
  it('always lists its system folders, and its own only while subscribed', async () => {
    subscription.subscribed = false
    const sidebar = await mount()
    await sidebar.openMore()

    expect(sidebar.labels()).toEqual(expect.arrayContaining(['Inbox', 'Sent', 'Archive', 'Trash']))
    expect(sidebar.labels()).not.toContain('Receipts')
  })
})

describe('the way to Contacts', () => {
  it("is the last row, and opens the account's contacts", async () => {
    const sidebar = await mount()

    expect(sidebar.labels().at(-1)).toBe('Contacts')
    expect(sidebar.row('Contacts')!.dataset.to).toBe('/contacts/account/acc/contacts')

    cleanup?.()
    subscription.accountId = 'a/b#c?d'
    expect((await mount()).row('Contacts')!.dataset.to).toBe(
      '/contacts/account/a%2Fb%23c%3Fd/contacts',
    )
  })

  it('opens Contacts in the last used account from All accounts', async () => {
    current.route = { name: 'mail-unified', params: { folder: 'inbox' }, query: {}, meta: {} }
    const sidebar = await mount()

    expect(sidebar.labels().at(-1)).toBe('Contacts')
    expect(sidebar.row('Contacts')!.dataset.to).toBe('/contacts')
  })

  it('stays out of the admin dashboard and of a site without mail accounts', async () => {
    current.route = { name: 'admin-overview', params: {}, query: {}, meta: { isDashboard: true } }
    expect((await mount()).row('Contacts')).toBeNull()

    current.route = { name: 'mail-mailbox', params: { mailbox: 'inbox' }, query: {}, meta: {} }
    subscription.jmap = false
    expect((await mount()).row('Contacts')).toBeNull()
  })
})

describe('during a search', () => {
  const searchIn = (accountId: string, query: Record<string, string> = {}) => {
    const params = { accountId, mailbox: 'search', threadID: 't7' }
    current.route = { name: 'mail-mail', params, query: { text: 'invoice', ...query }, meta: {} }
  }
  afterEach(() => rememberUnified(false))

  it.each([
    ['another account', {}],
    ['every account', { all_accounts: '1' }],
  ])("keeps the user's own folders while it looks in %s", async (_where, query) => {
    searchIn('other', query)
    const labels = (await mount()).labels()
    expect(labels).toContain('Receipts')
    expect(labels).not.toContain('Clients')
  })

  it.each([
    ["files a found mail in the user's own folder", 'acc', [['m5']]],
    ['refuses a mail found in another account', 'other', []],
  ])('%s when it is dropped there', async (_outcome, accountId, drops) => {
    drag.dragging = true
    drag.drop.mockClear()
    searchIn(accountId)
    await mount()
    document
      .querySelector('[data-row="Receipts"]')!
      .dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
    drag.dragging = false
    expect(drag.drop.mock.calls).toEqual(drops)
  })

  it('keeps the merged folders when it was opened from All accounts', async () => {
    rememberUnified(true)
    searchIn('other')
    const labels = (await mount()).labels()
    expect(labels).toContain('Clients')
    expect(labels).not.toContain('Receipts')
  })
})
