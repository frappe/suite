import dayjs from 'dayjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, shallowRef, type App } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import MailThread from '@/apps/mail/components/MailThread.vue'
import type { Mail } from '@/apps/mail/types'
import { contents } from '@/apps/mail/utils/conversationContent'

const content = vi.hoisted(() => (id: string, html: string, clipped = false) => ({
  name: `alice@example.com|${id}`,
  id,
  thread_id: 'one',
  message_id: `${id}@example.com`,
  in_reply_to: null,
  from_name: 'Bob',
  from_email: 'bob@example.com',
  subject: 'Release',
  received_at: '2026-10-30T08:00:00Z',
  has_body: 1,
  clipped: clipped ? 1 : 0,
  reacts_with: [],
  mailing_list: 0,
  html_body: clipped ? html.slice(0, 20) : html,
  text_body: '',
  preview: id,
  recipients: [],
  reply_to: [],
  attachments: [],
  dsn_blob_id: null,
}))

const actedOn = vi.hoisted(() => new Map<string, Mail>())
const composers = vi.hoisted(() => new Map<string, () => Promise<void>>())

const empty = vi.hoisted(() => async () => {
  const { defineComponent } = await import('vue')
  return { default: defineComponent({ render: () => null }) }
})
vi.mock('@/apps/mail/components/MailActions.vue', async () => {
  const { defineComponent, watchEffect } = await import('vue')
  return {
    default: defineComponent({
      props: { mail: { type: Object, required: true } },
      setup(props) {
        // SAFETY: MailThread hands every message's actions one of the thread's mails.
        watchEffect(() => actedOn.set(props.mail.name, props.mail as Mail))
        return () => null
      },
    }),
  }
})
vi.mock('@/apps/mail/components/ThreadHeader.vue', empty)
vi.mock('@/apps/mail/components/SendMail.vue', empty)
vi.mock('@/apps/mail/components/ComposeMailEditor.vue', async () => {
  const { defineComponent, h, watchEffect } = await import('vue')
  return {
    default: defineComponent({
      props: {
        mailDetails: { type: Object, default: undefined },
        showSent: { type: Function, default: undefined },
      },
      setup(props) {
        watchEffect(() => {
          if (props.mailDetails && props.showSent)
            // SAFETY: MailThread passes showSent as an async function of no arguments.
            composers.set(props.mailDetails.name, props.showSent as () => Promise<void>)
        })
        return () => h('div', { 'data-composer': '' }, props.mailDetails?.html_body)
      },
    }),
  }
})
vi.mock('@/apps/mail/components/MailDetails.vue', empty)
vi.mock('@/apps/mail/components/MailDetailsPopover.vue', empty)
vi.mock('@/apps/mail/components/SenderCard.vue', empty)
vi.mock('@/apps/mail/components/MessageReactions.vue', empty)
vi.mock('@/apps/mail/components/MailDate.vue', empty)
vi.mock('@/apps/mail/components/AttachmentViewer.vue', empty)
vi.mock('@/apps/mail/components/EmailContent.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: { content: { type: String, default: '' } },
      setup: (props) => () => h('div', { 'data-body': '' }, props.content),
    }),
  }
})

const server = await vi.hoisted(async () =>
  (await import('vue')).reactive({
    // SAFETY: widens the empty start; each test opens the conversation it reads.
    opened: undefined as unknown,
    whole: new Map<string, string>(),
    reads: new Array<{ ids: string[]; full: boolean }>(),
    // SAFETY: widens the empty start; a test that holds the reads sets the promise they wait on.
    holding: undefined as Promise<void> | undefined,
    recipients: new Map<string, { type: string; email: string; display_name: string }[]>(),
    failing: false,
    rereads: new Array<{ contents?: boolean }>(),
  }),
)
const inputs = vi.hoisted(() => ({ worked: 0 }))
vi.mock('@/api', async (original) => {
  const actual = await original<typeof import('@/api')>()
  const { reactive, watch } = await import('vue')
  const observe = (input: () => unknown) => {
    watch(
      () => {
        inputs.worked += 1
        return JSON.stringify(input())
      },
      () => {},
      { immediate: true, flush: 'sync' },
    )
    return reactive({ data: undefined, status: 'success', refetch: async () => {} })
  }
  const read = async (input: { account: string; ids: string[]; full?: boolean }) => {
    server.reads.push({ ids: input.ids, full: !!input.full })
    await server.holding
    if (server.failing) throw new Error('offline')
    return input.ids.map((id) => ({
      ...content(id, server.whole.get(id) ?? `<p>${id}</p>`, !input.full && server.whole.has(id)),
      recipients: server.recipients.get(id) ?? [],
    }))
  }
  return {
    ...actual,
    client: {
      ...actual.client,
      query: (reference: unknown, input: never) => {
        if (reference !== actual.api.mail.threads.open) return read(input)
        server.rereads.push(input)
        // SAFETY: a test opens the conversation before it is read again; `opened` is that answer.
        return Promise.resolve({ ...(server.opened as object), messages: [] })
      },
    },
    useQuery: (reference: unknown, input: () => unknown) =>
      reference === actual.api.mail.threads.open
        ? reactive({
            get data() {
              return server.opened
            },
            status: 'success',
            error: null,
            isFetching: false,
            refetch: async () => server.opened,
          })
        : observe(input),
    useMutation: () => ({ run: vi.fn() }),
  }
})
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({ globalScreenedAddresses: { data: [] } }),
}))
vi.mock('@/apps/mail/utils/accountScope', async () => {
  const { ref } = await import('vue')
  return {
    provideAccountScope: () => ({
      accountId: ref('alice@example.com'),
      account: ref({}),
      identities: ref({ data: [{ email: 'alice@example.com' }] }),
      screenedAddresses: ref({ data: [] }),
      mailboxIds: ref({ sent: 'sent', drafts: 'drafts' }),
      mailboxes: ref({ data: [] }),
    }),
  }
})
vi.mock('@/apps/mail/utils/composables', async () => {
  const { ref } = await import('vue')
  return {
    useScreenSize: () => ({ isMobile: ref(false) }),
    useComposeMail: () => ({ requestCompose: () => {} }),
    useSettings: () => ({}),
    useTheme: () => ({ dataTheme: ref('light') }),
    useListReload: () => ({ requestListReload: () => {} }),
    useUndo: () => ({ setUndoAction: () => {}, retireUndoAction: () => {} }),
    useDiscardingDrafts: () => ({
      isHeld: () => false,
      heldDrafts: ref(new Set()),
      takeRestoredDraft: () => undefined,
    }),
  }
})
vi.mock('@/apps/mail/composables/useScreener', async () => {
  const { ref } = await import('vue')
  return {
    trustableDomains: [],
    useScreener: () => ({ version: ref(0), isActive: () => false }),
  }
})
const unsubscribing = vi.hoisted(() => ({ asksAbout: (): Mail[] => [] }))
vi.mock('@/apps/mail/composables/useUnsubscribe', () => ({
  useUnsubscribe: (_account: () => string, messages: () => Mail[]) => {
    unsubscribing.asksAbout = messages
    return {
      offers: () => false,
      isUnsubscribed: () => false,
      unsubscribe: () => {},
    }
  },
}))
vi.mock('@/apps/mail/composables/useMessageReactions', () => ({
  useMessageReactions: () => ({ reactionsOn: () => [], react: () => {} }),
}))

vi.mock('@/apps/mail/router', () => ({ isMailRoute: () => true }))

let app: App | undefined
const root = document.createElement('div')
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  actedOn.clear()
  composers.clear()
  server.reads.length = 0
  server.whole.clear()
  server.holding = undefined
  server.recipients.clear()
  server.failing = false
  server.rereads.length = 0
})
afterEach(() => {
  contents.clear()
  app?.unmount()
  root.remove()
})

const entry = (id: string, at: number, fields: Record<string, unknown> = {}) => ({
  id,
  received_at: `2026-10-30T${String(8 + Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}:00Z`,
  seen: 0,
  draft: 0,
  flagged: 0,
  junk: 0,
  unscreened: 0,
  mailbox_ids: ['inbox'],
  ...fields,
})

const listed = await vi.hoisted(async () =>
  (await import('vue')).shallowRef<object>({ thread_id: 'one' }),
)

const reader = shallowRef<InstanceType<typeof MailThread>>()
const openConversation = async (index: ReturnType<typeof entry>[], open: string[]) => {
  server.opened = {
    thread_id: 'one',
    subject: 'Release',
    index,
    messages: open.map((id) =>
      content(id, server.whole.get(id) ?? `<p>${id}</p>`, server.whole.has(id)),
    ),
  }
  window.__ = (text: string) => text
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  })
  await router.push('/mail/inbox/one')
  app = createApp({
    setup: () => () =>
      h(MailThread, {
        ref: reader,
        mailbox: 'inbox',
        threadID: 'one',
        threads: [],
        marksSeen: false,
        listed: listed.value,
      }),
  })
  app.config.globalProperties.__ = window.__
  app.use(router)
  app.provide('$user', { data: {} })
  app.provide('$dayjs', dayjs)
  document.body.appendChild(root)
  app.mount(root)
  await settle()
}
const settle = async () => {
  for (let turn = 0; turn < 4; turn++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}
const cards = () =>
  [...root.querySelectorAll<HTMLElement>('[data-mail-name]')].map((card) =>
    card.dataset.mailName!.split('|').pop(),
  )
const fold = () => root.querySelector<HTMLButtonElement>('[data-fold]')

const flood = () => Array.from({ length: 200 }, (_, i) => entry(`m${i}`, i))
const floodOpen = ['m0', ...Array.from({ length: 20 }, (_, i) => `m${180 + i}`)]

it('opens an unread flood on its first and newest twenty, the rest folded and counted', async () => {
  await openConversation(flood(), floodOpen)

  expect(cards()).toEqual(floodOpen)
  expect(fold()?.textContent).toContain('179 more messages')
  expect(server.reads).toEqual([])
})

it('reads the folded messages it brings out, twenty-five at a time, newest first', async () => {
  await openConversation(flood(), floodOpen)

  fold()!.click()
  await settle()
  expect(server.reads).toEqual([
    { ids: Array.from({ length: 25 }, (_, i) => `m${155 + i}`), full: false },
  ])
  expect(cards()).toHaveLength(21 + 25)
  expect(fold()?.textContent).toContain('154 more messages')

  fold()!.click()
  await settle()
  expect(server.reads.at(-1)?.ids).toEqual(Array.from({ length: 25 }, (_, i) => `m${130 + i}`))
})

it('asks how to unsubscribe only from the messages drawn open, never the folded ones', async () => {
  const asksAbout = () => unsubscribing.asksAbout().map((mail) => mail.id)
  await openConversation(flood(), floodOpen)
  expect(asksAbout()).toEqual(floodOpen)

  fold()!.click()
  await settle()
  expect(asksAbout()).toHaveLength(21 + 25)
})

it('asks how to unsubscribe from a read message only once it is expanded', async () => {
  const seen = (id: string, at: number) => entry(id, at, { seen: 1 })
  await openConversation([seen('m0', 0), seen('m1', 1), seen('m2', 2)], ['m0', 'm1', 'm2'])
  const asksAbout = () => unsubscribing.asksAbout().map((mail) => mail.id)
  expect(asksAbout()).toEqual(['m2'])

  actedOn.get('alice@example.com|m0')!.collapsed = false
  await settle()
  expect(asksAbout()).toEqual(['m0', 'm2'])
})

it('opens a draft only once its text is here, never blank', async () => {
  let arrive = () => {}
  server.holding = new Promise((resolve) => (arrive = resolve))
  const draft = entry('reply', 1, { draft: 1, mailbox_ids: ['drafts'] })
  await openConversation([entry('m0', 0), draft], ['m0'])
  const composer = () => root.querySelector('[data-composer]')
  expect(composer()).toBeNull()
  expect(root.textContent).toContain('Loading draft')

  arrive()
  await settle()
  expect(composer()?.textContent).toBe('<p>reply</p>')
  server.holding = undefined
})

it('reads a clipped message whole when asked, and shows it in place', async () => {
  const whole = `<p>${'release notes '.repeat(50)}</p>`
  server.whole.set('m1', whole)
  await openConversation([entry('m0', 0), entry('m1', 1)], ['m0', 'm1'])
  const shown = actedOn.get('alice@example.com|m1')!
  expect(shown.clipped).toBe(1)

  const viewAll = [...root.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('View entire message'),
  )!
  viewAll.click()
  await settle()

  expect(server.reads).toEqual([{ ids: ['m1'], full: true }])
  expect(actedOn.get('alice@example.com|m1')).toBe(shown)
  expect(shown.html_body).toBe(whole)
  expect(shown.clipped).toBe(0)
})

it('waits for the whole of a clipped message before quoting it in a reply', async () => {
  const whole = `<p>${'the whole of it '.repeat(40)}</p>`
  server.whole.set('m1', whole)
  await openConversation([entry('m0', 0, { seen: 1 }), entry('m1', 1)], ['m0', 'm1'])
  let release = () => {}
  server.holding = new Promise<void>((resolve) => (release = resolve))

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }))
  await settle()
  expect(composers.size).toBe(0)

  release()
  await settle()
  expect(server.reads.at(-1)).toEqual({ ids: ['m1'], full: true })
  expect([...composers.keys()]).toEqual(['draft:alice@example.com|m1'])
})

it('takes its messages out of a folder while a reply is being written', async () => {
  await openConversation([entry('m0', 0, { mailbox_ids: ['inbox', 'plans'] })], ['m0'])
  const foldersOf = () =>
    actedOn.get('alice@example.com|m0')?.mailboxes.map((folder) => folder.mailbox_id)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }))
  await settle()
  expect([...composers.keys()]).toEqual(['draft:alice@example.com|m0'])
  expect(foldersOf()).toEqual(['inbox', 'plans'])

  expect(() => reader.value!.syncMailboxMembership('plans', false)).not.toThrow()
  expect(foldersOf()).toEqual(['inbox'])
})

it('puts a message that arrives in its date order, and drops one deleted elsewhere', async () => {
  await openConversation(
    [entry('m0', 0, { seen: 1 }), entry('m1', 10, { seen: 1 }), entry('m2', 20)],
    ['m0', 'm1', 'm2'],
  )
  expect(cards()).toEqual(['m0', 'm1', 'm2'])

  server.opened = {
    thread_id: 'one',
    subject: 'Release',
    index: [entry('m0', 0, { seen: 1 }), entry('m5', 5), entry('m2', 20, { seen: 1 })],
    messages: ['m0', 'm5', 'm2'].map((id) => content(id, `<p>${id}</p>`)),
  }
  await settle()

  expect(cards()).toEqual(['m0', 'm5', 'm2'])
  expect(actedOn.get('alice@example.com|m2')?.seen).toBe(1)
})

it('brings folded messages out only once their bodies are read, spinning while they are', async () => {
  await openConversation(flood(), floodOpen)
  let land!: () => void
  server.holding = new Promise((resolve) => (land = resolve))

  fold()!.click()
  await settle()
  expect(cards()).toEqual(floodOpen)
  expect(fold()?.getAttribute('aria-busy')).toBe('true')

  land()
  await settle()
  expect(cards()).toHaveLength(21 + 25)
  expect(
    root.querySelector('[data-mail-name="alice@example.com|m179"] [data-body]')?.textContent,
  ).toBe('<p>m179</p>')
  expect(fold()?.getAttribute('aria-busy')).toBe('false')
})

it('knows whom a message brought out of the fold went to, for Reply all', async () => {
  server.recipients.set('m179', [
    { type: 'To', email: 'alice@example.com', display_name: 'Alice' },
    { type: 'Cc', email: 'carol@example.com', display_name: 'Carol' },
  ])
  await openConversation(flood(), floodOpen)

  fold()!.click()
  await settle()

  const cc = actedOn.get('alice@example.com|m179')?.groupedRecipients?.cc ?? []
  expect(cc.map((recipient: { email: string }) => recipient.email)).toEqual(['carol@example.com'])
})

it('says a message could not be loaded, and reads it again on asking', async () => {
  await openConversation(flood(), floodOpen)
  server.failing = true

  fold()!.click()
  await settle()
  expect(root.textContent).toContain('couldn’t be loaded')

  server.failing = false
  ;[...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Try again'))!.click()
  await settle()

  expect(
    root.querySelector('[data-mail-name="alice@example.com|m155"] [data-body]')?.textContent,
  ).toBe('<p>m155</p>')
})

it('keeps saying where the new messages begin once they are read', async () => {
  await openConversation(
    [entry('m0', 0, { seen: 1 }), entry('m1', 10), entry('m2', 20)],
    ['m0', 'm1', 'm2'],
  )
  expect(root.textContent).toContain('2 new messages')

  server.opened = {
    thread_id: 'one',
    subject: 'Release',
    index: [
      entry('m0', 0, { seen: 1 }),
      entry('m1', 10, { seen: 1 }),
      entry('m2', 20, { seen: 1 }),
    ],
    messages: ['m0', 'm1', 'm2'].map((id) => content(id, `<p>${id}</p>`)),
  }
  await settle()

  expect(root.textContent).toContain('2 new messages')
})

it('reads again without the content it holds, and reads the content of what arrived', async () => {
  await openConversation([entry('m0', 0, { seen: 1 }), entry('m1', 10, { seen: 1 })], ['m0', 'm1'])
  server.reads.length = 0

  server.opened = {
    thread_id: 'one',
    subject: 'Release',
    index: [entry('m0', 0, { seen: 1 }), entry('m1', 10, { seen: 1 }), entry('m2', 20)],
    messages: ['m0', 'm1'].map((id) => content(id, `<p>${id}</p>`)),
  }
  server.rereads.length = 0
  listed.value = { thread_id: 'one' }
  await settle()

  expect(server.rereads).toEqual([expect.objectContaining({ thread_id: 'one', contents: false })])
  expect(cards()).toEqual(['m0', 'm1', 'm2'])
  expect(server.reads).toEqual([{ ids: ['m2'], full: false }])
})

it('reads a long conversation again without working out a request for each of its messages', async () => {
  const seen = Array.from({ length: 200 }, (_, i) => entry(`m${i}`, i, { seen: 1 }))
  await openConversation(seen, ['m0', 'm199'])
  inputs.worked = 0

  listed.value = { thread_id: 'one' }
  await settle()
  expect(server.rereads).toHaveLength(1)
  expect(inputs.worked).toBeLessThan(10)
})
