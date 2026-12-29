import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type RouteLocationNormalized } from 'vue-router'

import { mailGuard } from './router'
import { routes } from './routes'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const state = vi.hoisted(() => ({
  user: fromPartial<Record<string, unknown> | undefined>({}),
  mailboxes: fromPartial<{ id: string }[] | undefined>([{ id: 'inbox' }]),
  fetched: fromPartial<string[]>([]),
  moved: fromPartial<(string | undefined)[]>([]),
}))

vi.mock('@/router', () => ({ default: {} }))
vi.mock('@/apps/mail/runtime', () => ({}))
vi.mock('@/boot/session', () => ({ useSessionStore: () => ({ isLoggedIn: true }) }))
vi.mock('@/platform/session', () => ({
  registerAccountReader: vi.fn(),
  useSession: () => ({
    user: { value: null },
    onLogout: vi.fn(),
    capabilities: { value: { suiteAdmin: !!state.user.is_suite_admin } },
  }),
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({
    userResource: {
      get data() {
        return state.user
      },
    },
    loadUser: () => {
      state.fetched.push('user')
      state.user ??= { is_jmap_configured: true }
      return Promise.resolve(state.user)
    },
    mailboxes: {
      refetch: () => {
        state.fetched.push('mailboxes')
        return Promise.resolve()
      },
      get data() {
        return state.mailboxes
      },
    },
    resolveAccount: (_accounts: unknown, account?: string) => state.moved.push(account),
    accountId: 'acc',
    mailboxIds: {},
  }),
}))

const replace = vi.fn()
const to = (
  name: string,
  meta: Record<string, unknown> = {},
  params: Record<string, string> = {},
) => fromPartial<RouteLocationNormalized>({ name, meta, params, query: {} })
const dashboard = to('mail-domains', { isDashboard: true })

describe('who reaches the Admin Dashboard', () => {
  beforeEach(() => {
    replace.mockClear()
    vi.stubGlobal('window', { location: { replace } })
    vi.stubGlobal('document', { referrer: '' })
  })

  it('an admin of a site connected to a Suite Cloud', async () => {
    state.user = { is_jmap_configured: true, is_suite_admin: true, has_mail_directory: true }
    expect(await mailGuard(dashboard)).toBeUndefined()
  })

  it('not an admin of a site without one: they keep their mailbox', async () => {
    state.user = {
      is_jmap_configured: true,
      is_suite_admin: true,
      has_mail_directory: false,
    }
    expect(await mailGuard(dashboard)).toEqual('/admin')
  })

  it('not someone with a mailbox who is no admin', async () => {
    state.user = {
      is_jmap_configured: true,
      is_suite_admin: false,
      has_mail_directory: true,
    }
    expect(await mailGuard(dashboard)).toEqual('/home')
  })

  it('an admin without a mailbox lands on it when the site is connected', async () => {
    state.user = {
      is_jmap_configured: false,
      is_suite_admin: true,
      has_mail_directory: true,
    }
    expect(await mailGuard(to('mail-root-shortcut'))).toEqual('/admin')
    expect(replace).not.toHaveBeenCalled()
  })

  it('an admin without a mailbox has nothing in Mail when it is not', async () => {
    state.user = {
      is_jmap_configured: false,
      is_suite_admin: true,
      has_mail_directory: false,
    }
    expect(await mailGuard(dashboard)).toEqual('/admin')
    expect(await mailGuard(to('mail-root-shortcut', { shortcut: true }))).toBeUndefined()
    expect(replace).not.toHaveBeenCalled()
  })

  it('anyone without a mailbox opens a MIME page', async () => {
    state.user = {
      is_jmap_configured: false,
      is_suite_admin: false,
      has_mail_directory: false,
    }
    expect(
      await mailGuard(to('mail-mime-message', { allowGuest: true }, { id: 'm1' })),
    ).toBeUndefined()
  })
})

describe('mail without a Suite Cloud', () => {
  it('opens for anyone with a mailbox', async () => {
    state.user = {
      is_jmap_configured: true,
      is_suite_admin: false,
      has_mail_directory: false,
    }
    const mailbox = to('mail-mailbox', {}, { accountId: 'acc', mailbox: 'inbox' })
    expect(await mailGuard(mailbox)).toBeUndefined()
  })
})

describe('what a navigation waits for', () => {
  beforeEach(() => {
    state.fetched = []
    state.mailboxes = [{ id: 'inbox' }]
  })
  const thread = to('mail-mail', {}, { accountId: 'acc', mailbox: 'inbox', threadID: 't1' })

  it('nothing, once the user and the mailboxes are loaded: opening a thread fetches neither', async () => {
    state.user = { is_jmap_configured: true }
    await mailGuard(thread)
    expect(state.fetched).toEqual([])
  })

  it('the user and the mailboxes, when not loaded yet', async () => {
    state.user = undefined
    state.mailboxes = undefined
    await mailGuard(thread)
    expect(state.fetched).toEqual(['user', 'mailboxes'])
  })
})

async function land(path: string): Promise<RouteLocationNormalized | undefined> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/mail', component: { render: () => null }, children: routes }],
  })
  router.beforeEach(mailGuard)
  let landed: RouteLocationNormalized | undefined
  router.beforeEach((to) => {
    landed = to
    return false
  })
  await router.push(path)
  return landed
}

describe('where /mail lands', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    state.user = { is_jmap_configured: true }
  })

  it('the first folder, when the account has one', async () => {
    state.mailboxes = [{ id: 'inbox' }]
    const landed = await land('/mail')
    expect([landed?.name, landed?.params]).toEqual([
      'mail-mailbox',
      { accountId: 'acc', mailbox: 'inbox' },
    ])
  })

  it.each([
    ['has no folders yet', []],
    ['could not list its folders', undefined],
  ])('a page saying the mailbox is not ready, when the account %s', async (_case, mailboxes) => {
    state.mailboxes = mailboxes
    expect((await land('/mail'))?.fullPath).toBe('/mail/not-ready')
  })

  it('the first folder again, once the mailbox is ready', async () => {
    state.mailboxes = [{ id: 'inbox' }]
    expect((await land('/mail/not-ready'))?.name).toBe('mail-mailbox')
  })
})

describe('"All accounts" with one account', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    state.user = { is_jmap_configured: true, accounts: [{ id: 'acc' }] }
    state.mailboxes = [
      { id: 'a', slug: 'inbox' },
      { id: 'e', slug: 'sent' },
    ]
  })

  it("opens the account's own folder of that name", async () => {
    const landed = await land('/mail/all/sent?filter=unread')
    expect([landed?.name, landed?.params, landed?.query]).toEqual([
      'mail-mailbox',
      { accountId: 'acc', mailbox: 'sent' },
      { filter: 'unread' },
    ])
  })

  it('opens a thread there in that folder', async () => {
    const landed = await land('/mail/all/inbox/account/acc/t9')
    expect([landed?.name, landed?.params]).toEqual([
      'mail-mail',
      { accountId: 'acc', mailbox: 'inbox', threadID: 't9' },
    ])
  })

  it('opens Starred, which is no folder', async () => {
    const landed = await land('/mail/all/starred')
    expect([landed?.name, landed?.params]).toEqual([
      'mail-mailbox',
      { accountId: 'acc', mailbox: 'starred' },
    ])
  })

  it('opens the first folder when the account has none of that name', async () => {
    const landed = await land('/mail/all/receipts')
    expect([landed?.name, landed?.params]).toEqual([
      'mail-mailbox',
      { accountId: 'acc', mailbox: 'inbox' },
    ])
  })

  it('stays merged with a second account to merge', async () => {
    state.user = { is_jmap_configured: true, accounts: [{ id: 'acc' }, { id: 'other' }] }
    const landed = await land('/mail/all/sent')
    expect([landed?.name, landed?.params]).toEqual(['mail-unified', { folder: 'sent' }])
  })
})

describe("the user's own account", () => {
  const open = async (name: string, params: Record<string, string>) => {
    state.moved = []
    await mailGuard(to(name, {}, { accountId: 'other', ...params }))
    return state.moved
  }
  beforeEach(() => {
    state.user = { is_jmap_configured: true, accounts: [{ id: 'acc' }, { id: 'other' }] }
  })

  it('moves to the account of a folder that is opened', async () => {
    expect(await open('mail-mailbox', { mailbox: 'inbox' })).toEqual(['other'])
  })

  it('stays while a search, a mail it found or a reply to one is in another account', async () => {
    expect(await open('mail-mailbox', { mailbox: 'search' })).toEqual([])
    expect(await open('mail-mail', { mailbox: 'search', threadID: 't7' })).toEqual([])
    expect(await open('mail-compose', {})).toEqual([])
  })
})
