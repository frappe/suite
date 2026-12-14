import { useKeyboardShortcut } from 'frappe-ui'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'

import { useScreenSize } from '@/apps/mail/utils/composables'
import { translate } from '@/platform/translation'

import { useMailCompose, type MailRecipient } from '.'

const server = vi.hoisted<{
  asked: string[]
  mailAccounts: boolean
  identitiesAsked: number
  identitiesAnswered: Promise<void>
  saves: { method: string; body: Record<string, unknown> }[]
  saveAnswered: Promise<void>
}>(() => ({
  asked: [],
  mailAccounts: true,
  identitiesAsked: 0,
  identitiesAnswered: Promise.resolve(),
  saves: [],
  saveAnswered: Promise.resolve(),
}))
vi.hoisted(() => {
  const account = {
    account: 'acc',
    id: 'acc',
    _name: 'maya@example.com',
    is_personal: true,
    in_mail: true,
    in_calendar: true,
    jmap_account: 'acc',
    default_outgoing_email: 'maya@example.com',
    enable_screening: false,
    block_remote_images: false,
    on_block_old_mail: 'Keep',
  }
  const user = {
    name: 'maya@example.com',
    email: 'maya@example.com',
    full_name: 'Maya',
    first_name: 'Maya',
    last_name: null,
    enabled: 1,
    user_image: null,
    user_type: 'System User',
    username: null,
    api_key: null,
    time_zone: 'UTC',
    system_time_zone: 'UTC',
    group_by_date: 0,
    show_reading_pane: 0,
    undo_send_period: '10',
    user_settings: '{}',
    is_suite_admin: false,
    is_system_manager: false,
    is_jmap_configured: true,
    max_attachment_size: 25_000_000,
    inbox_tabs: [],
    split_inbox: 0,
    all_mail_tab: 1,
    notify_categories: [],
    notify_unknown_senders: 0,
    email_classification: false,
    has_mail_directory: false,
    accounts: [account],
  }
  const alias = {
    name: 'id-1',
    account: 'acc',
    id: 'id-1',
    _name: 'Maya',
    email: 'maya.lead@example.com',
    bcc: [],
    reply_to: [],
    html_signature: '',
    text_signature: '',
    may_delete: 1,
    owner: 'maya@example.com',
    modified_by: 'maya@example.com',
    creation: '2026-01-01 00:00:00',
    modified: '2026-01-01 00:00:00',
  }
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    const method = url.pathname.split('.').at(-1) ?? ''
    server.asked.push(method)
    if (method === 'get_user_info' || method === 'get_identities') {
      server.identitiesAsked++
      await server.identitiesAnswered
    }
    if (method === 'create_mail' || method === 'update_draft_mail') {
      server.saves.push({ method, body: JSON.parse(String(init?.body ?? '{}')) })
      await server.saveAnswered
      const draft = { name: 'draft-1', id: 'draft-1', status: 'Drafted', error: null }
      const sent = {
        thread_id: null,
        submission_id: null,
        refused_recipients: [],
        refused_recipients: [],
        send_at: null,
        undo_send_period: null,
      }
      return Response.json({ message: { ...draft, ...sent } })
    }
    const message =
      method === 'get_user_info'
        ? { ...user, accounts: server.mailAccounts ? [account] : [] }
        : method === 'get_identities'
          ? [alias]
          : []
    return new Response(JSON.stringify({ message }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
})

const signIn = vi.hoisted(() => ({ as: (_id: string) => {} }))
vi.mock('@/platform/session', async (original) => {
  const { ref } = await import('vue')
  const session = {
    status: ref('authenticated'),
    user: ref({ id: 'maya@example.com', fullName: 'Maya', avatar: null }),
    capabilities: ref({}),
    onLogout: () => () => {},
  }
  signIn.as = (id) => (session.user.value = { id, fullName: 'Maya', avatar: null })
  return { ...(await original<object>()), useSession: () => session }
})

const composerModule = vi.hoisted(() => ({ evaluated: 0, failNext: false }))
vi.mock('./composables/mountComposeHost', async (original) => {
  if (composerModule.failNext) {
    composerModule.failNext = false
    throw new TypeError('Failed to fetch dynamically imported module')
  }
  composerModule.evaluated++
  return original()
})

const toasts = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { defineComponent } = await import('vue')
  const shut = defineComponent({ setup: () => () => null })
  return {
    ...(await import('../../../../node_modules/frappe-ui/src/components/Avatar')),
    ...(await import('../../../../node_modules/frappe-ui/src/components/Button')),
    ...(await import('../../../../node_modules/frappe-ui/src/components/Combobox')),
    ...(await import('../../../../node_modules/frappe-ui/src/components/Dropdown')),
    ...(await import('../../../../node_modules/frappe-ui/src/components/Popover')),
    ...(await import('../../../../node_modules/frappe-ui/src/components/Tooltip')),
    ...(await import('../../../../node_modules/frappe-ui/src/composables/usePortalTarget')),
    ...(await import('../../../../node_modules/frappe-ui/src/utils/useFileUpload')),
    ...(await import('../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')),
    Dialog: shut,
    ErrorMessage: shut,
    FormControl: shut,
    LoadingIndicator: shut,
    toast: { ...toasts, success: vi.fn(), dismiss: vi.fn(), warning: vi.fn(), info: vi.fn() },
  }
})
const { none } = vi.hoisted(() => ({ none: () => ({ default: { render: () => null } }) }))
vi.mock('@/apps/mail/components/Modals/ContactsModal.vue', none)
vi.mock('@/apps/mail/components/Modals/ScheduleSendModal.vue', none)
vi.mock('@/apps/mail/router', () => ({ default: {} }))

Element.prototype.scrollIntoView = () => {}

const { isMobile } = useScreenSize()
const apps: ReturnType<typeof createApp>[] = []
let signIns = 0
beforeEach(() => {
  signIn.as(`maya+${++signIns}@example.com`)
  server.asked = []
  server.mailAccounts = true
  server.identitiesAnswered = Promise.resolve()
  server.saves = []
  server.saveAnswered = Promise.resolve()
  isMobile.value = false
  toasts.error.mockReset()
})
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

const PAGE = '/calendar/week/2026-11-18?event=standup'
const PARTICIPANTS: MailRecipient[] = [
  { email: 'dana@brightwave.example', display_name: 'Dana Whitfield' },
  { email: 'lee@northwind.example' },
]
const ADDRESSES = PARTICIPANTS.map(({ email }) => email)
const CHIPS = ['Dana Whitfield', 'lee@northwind.example']

const shortcuts = vi.hoisted(() => ({ dayView: vi.fn(), showShortcuts: vi.fn() }))
let pressed: Promise<void> | undefined

async function openPage(
  participants: MailRecipient[] = PARTICIPANTS,
): Promise<{ router: Router; leave: () => void; app: ReturnType<typeof createApp> }> {
  const Page = defineComponent({
    setup() {
      const mail = useMailCompose()
      useKeyboardShortcut([
        { combo: 'D', description: 'Day View', handler: shortcuts.dayView },
        {
          combo: 'Shift+Slash',
          description: 'View Shortcuts',
          allowInDialog: true,
          handler: shortcuts.showShortcuts,
        },
      ])
      return () =>
        h('button', { onClick: () => (pressed = mail.compose(participants)) }, 'Email participants')
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:any(.*)*', component: Page }],
  })
  await router.push(PAGE)
  const app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = translate
  app.use(createPinia())
  app.use(router)
  app.mount(document.body.appendChild(document.createElement('div')))
  apps.push(app)
  await vi.waitFor(() => expect(button('Email participants')).not.toBeNull())
  return { router, leave: () => app.unmount(), app }
}

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  ) ?? null
const composer = () => document.querySelector('[role="dialog"][aria-label="New message"]')
const recipients = () =>
  [...(composer()?.querySelectorAll('[data-recipient-input] button .truncate') ?? [])].map((name) =>
    name.textContent?.trim(),
  )

describe('writing to people from another app', { timeout: 30_000 }, () => {
  it('lets go of a load that fails after the page has gone', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const { leave } = await openPage()
    composerModule.failNext = true

    button('Email participants')!.click()
    leave()
    await pressed
    await new Promise((resolve) => setTimeout(resolve, 50))

    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
    expect(composerModule.failNext).toBe(false)
  })

  it('loads Mail on the press, not before, and tries again after a load that failed', async () => {
    await openPage()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(composerModule.evaluated).toBe(0)
    expect(server.asked).toEqual([])

    composerModule.failNext = true
    button('Email participants')!.click()
    await vi.waitFor(() => expect(toasts.error).toHaveBeenCalledOnce())
    expect(composer()).toBeNull()

    button('Email participants')!.click()
    await vi.waitFor(() => expect(composer()).not.toBeNull(), { timeout: 15_000 })
    expect(composerModule.evaluated).toBe(1)
  })

  it("on a desktop, opens Mail's composer over the page, addressed to them, and stays put", async () => {
    const { router } = await openPage()

    button('Email participants')!.click()

    await vi.waitFor(() => expect(composer()).not.toBeNull(), { timeout: 15_000 })
    await vi.waitFor(() => expect(recipients()).toEqual(CHIPS))
    expect(router.currentRoute.value.fullPath).toBe(PAGE)
  })

  it("leaves the page's own shortcuts alone while the reader types in the composer", async () => {
    await openPage()
    button('Email participants')!.click()
    await vi.waitFor(() => expect(composer()).not.toBeNull(), { timeout: 15_000 })
    const subject = composer()!.querySelector('input[aria-label="Subject"]')!
    const body = await vi.waitFor(() => {
      const editable = composer()!.querySelector<HTMLElement>('[contenteditable="true"]')
      expect(editable).not.toBeNull()
      return editable!
    })
    const press = (target: Element, key: 'd' | '?') =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          code: key === 'd' ? 'KeyD' : 'Slash',
          shiftKey: key === '?',
          bubbles: true,
        }),
      )
    shortcuts.dayView.mockReset()
    shortcuts.showShortcuts.mockReset()

    press(subject, 'd')
    press(body, 'd')
    press(subject, '?')

    expect(shortcuts.dayView).not.toHaveBeenCalled()
    expect(shortcuts.showShortcuts).not.toHaveBeenCalled()
    press(document.body, 'd')
    press(document.body, '?')
    expect(shortcuts.dayView).toHaveBeenCalledOnce()
    expect(shortcuts.showShortcuts).toHaveBeenCalledOnce()
  })

  it('keeps what was typed while a save was out when the page is left with the window open', async () => {
    const { leave } = await openPage()
    button('Email participants')!.click()
    await vi.waitFor(() => expect(composer()).not.toBeNull(), { timeout: 15_000 })
    const subject = composer()!.querySelector<HTMLInputElement>('input[aria-label="Subject"]')!
    const type = (text: string) => {
      subject.value = text
      subject.dispatchEvent(new Event('input', { bubbles: true }))
    }
    let answer!: () => void
    server.saveAnswered = new Promise((resolve) => (answer = resolve))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('Planning')
    await nextTick()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(server.saves).toHaveLength(1)
    type('Planning, Thursday at ten')

    leave()
    answer()
    vi.useRealTimers()

    await vi.waitFor(() => expect(server.saves).toHaveLength(2), { timeout: 5_000 })
    expect(server.saves[1]).toMatchObject({
      method: 'update_draft_mail',
      body: { id: 'draft-1', subject: 'Planning, Thursday at ten' },
    })
  })

  it('leaves out every address that is the reader’s own in Mail', async () => {
    await openPage([
      { email: 'Maya@Example.com' },
      ...PARTICIPANTS,
      { email: 'maya.lead@example.com', display_name: 'Maya' },
    ])

    button('Email participants')!.click()

    await vi.waitFor(() => expect(composer()).not.toBeNull(), { timeout: 15_000 })
    await vi.waitFor(() => expect(recipients()).toEqual(CHIPS))
  })

  it('on a desktop, closing the composer leaves the page where it was', async () => {
    const { router } = await openPage()
    button('Email participants')!.click()
    await vi.waitFor(() => expect(composer()).not.toBeNull(), { timeout: 15_000 })

    button('Close')!.click()

    await vi.waitFor(() => expect(composer()).toBeNull())
    expect(router.currentRoute.value.fullPath).toBe(PAGE)
  })

  it('on a phone, if asked all the same, goes to Mail by its compose link', async () => {
    isMobile.value = true
    const { router } = await openPage([{ email: 'maya@example.com' }, ...PARTICIPANTS])

    button('Email participants')!.click()

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/mail'), {
      timeout: 15_000,
    })
    expect(router.currentRoute.value.query).toEqual({ compose: '1', to: ADDRESSES.join(',') })
    expect(composer()).toBeNull()
  })

  it('on a desktop, with no Mail account, hands them to the device’s mail app', async () => {
    server.mailAccounts = false
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { router } = await openPage()

    button('Email participants')!.click()

    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce(), { timeout: 15_000 })
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toBe(`mailto:${ADDRESSES.join(',')}`)
    expect(composer()).toBeNull()
    expect(router.currentRoute.value.fullPath).toBe(PAGE)
    open.mockRestore()
  })

  it('opens nothing later for a page left while Mail was still loading', async () => {
    let answer!: () => void
    const { leave } = await openPage()
    server.identitiesAnswered = new Promise((resolve) => (answer = resolve))
    signIn.as(`maya+${++signIns}@example.com`)
    const asked = server.identitiesAsked

    button('Email participants')!.click()
    await vi.waitFor(() => expect(server.identitiesAsked).toBeGreaterThan(asked), {
      timeout: 15_000,
    })
    leave()
    answer()
    await pressed

    const { app } = await openPage()
    const { mountComposeHost } = await import('./composables/mountComposeHost')
    const host = mountComposeHost(app._context)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(composer()).toBeNull()
    host.unmount()
  })
})
