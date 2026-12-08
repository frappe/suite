import dayjs from 'dayjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computed,
  createApp,
  createBlock,
  h,
  nextTick,
  openBlock,
  reactive,
  ref,
  type App,
  type Component,
  type VNode,
} from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import MailThread from '@/apps/mail/components/MailThread.vue'
import type { Mail } from '@/apps/mail/types'
import { contents } from '@/apps/mail/utils/conversationContent'
import type { PrintedMessage } from '@/apps/mail/utils/printMail'
import { applyRouteMeta } from '@/platform/page-meta'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const rereads = vi.hoisted(() => new Array<{ thread_id?: string; contents?: boolean }>())
const writes = vi.hoisted(() => ({ settled: Promise.resolve() }))
const query = vi.hoisted(() => ({
  current: {
    data: fromPartial<Partial<Mail>[] | undefined>(undefined),
    status: 'pending',
    refetch: async () => {},
  },
}))
const threadReads = vi.hoisted(() => new Array<{ thread_id: string }>())
// SAFETY: widens the empty start; each test sets what the server holds.
const listed = vi.hoisted(() => ({ messages: undefined as unknown }))
vi.mock('@/api', async (original) => {
  const actual = await original<typeof import('@/api')>()
  const { watch } = await import('vue')
  const { conversationQuery, conversationReread } =
    await import('@/apps/mail/utils/conversation.test-support')
  const reread = conversationReread(() => query.current)
  return {
    ...actual,
    client: {
      ...actual.client,
      query: (reference: unknown, input: { thread_id?: string; contents?: boolean }) => {
        if (reference !== actual.api.mail.threads.open)
          // SAFETY: any other read goes to the real client as it was asked, reference and input alike.
          return actual.client.query(reference as never, input as never)
        rereads.push(input)
        return reread(input)
      },
    },
    useQuery: (reference: unknown, input: () => { thread_id?: string } | false) => {
      if (reference !== actual.api.mail.threads.open) return query.current
      watch(
        () => JSON.stringify(input()),
        (asked) => {
          if (asked !== 'false') threadReads.push(JSON.parse(asked))
        },
        { immediate: true, flush: 'sync' },
      )
      return conversationQuery(
        () =>
          query.current.data !== undefined || !Array.isArray(listed.messages)
            ? query.current
            : { data: listed.messages, status: 'success', refetch: async () => {} },
        input,
      )
    },
    useMutation: () => ({ run: vi.fn() }),
    writesSettled: () => writes.settled,
  }
})
const printing = vi.hoisted(() => ({
  printMessages: vi.fn<(subject: string, messages: readonly PrintedMessage[]) => void>(),
}))
vi.mock('@/apps/mail/utils/printMail', () => printing)
const platform = vi.hoisted(() => ({ mac: false }))
vi.mock('@/apps/mail/utils', async (original) => ({
  ...(await original<typeof import('@/apps/mail/utils')>()),
  get isMac() {
    return platform.mac
  },
}))
const own = vi.hoisted(() => ({ identities: new Array<{ email: string }>() }))
const folders = await vi.hoisted(async () =>
  (await import('vue')).reactive({ ids: {}, landed: true }),
)
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({ globalScreenedAddresses: { data: [] } }),
}))
vi.mock('@/apps/mail/utils/accountScope', () => ({
  provideAccountScope: () => ({
    accountId: ref('alice@example.com'),
    account: ref({}),
    identities: ref({ data: own.identities }),
    screenedAddresses: ref({ data: [] }),
    mailboxIds: computed(() => (folders.landed ? folders.ids : {})),
    mailboxes: computed(() => ({ data: folders.landed ? [] : undefined })),
  }),
}))
vi.mock('@/apps/mail/utils/composables', () => ({
  useScreenSize: () => ({ isMobile: ref(false) }),
  useComposeMail: () => ({}),
  useSettings: () => ({}),
  useTheme: () => ({ dataTheme: ref('light') }),
  useListReload: () => ({ requestListReload: () => {} }),
  useUndo: () => ({ setUndoAction: () => {}, retireUndoAction: () => {} }),
  useDiscardingDrafts: () => ({
    isHeld: () => false,
    heldDrafts: ref(new Set()),
    takeRestoredDraft: () => undefined,
  }),
}))
vi.mock('@/apps/mail/composables/useScreener', () => ({
  trustableDomains: [],
  useScreener: () => ({ version: ref(0) }),
}))
vi.mock('@/apps/mail/composables/useUnsubscribe', () => ({ useUnsubscribe: () => ({}) }))
vi.mock('@/apps/mail/composables/useMessageReactions', () => ({
  useMessageReactions: () => ({ reactionsOn: () => [], react: () => {} }),
}))

let app: App | undefined
const root = document.createElement('div')
afterEach(() => {
  contents.clear()
  listed.messages = undefined
  app?.unmount()
  root.remove()
  document.querySelectorAll('[role="dialog"]').forEach((dialog) => dialog.remove())
  printing.printMessages.mockClear()
  threadReads.length = 0
  platform.mac = false
  own.identities = []
  folders.ids = {}
  folders.landed = true
})

const mail = (name: string, fields: Partial<Mail> = {}) => ({
  id: name,
  name,
  thread_id: name,
  subject: '',
  seen: 1,
  draft: 0,
  from_email: 'bob@example.com',
  recipients: [],
  reply_to: [],
  attachments: [],
  mailboxes: [],
  received_at: '2026-10-30T08:00:00Z',
  ...fields,
})

const mount = async (draw: (reader: Component) => VNode, path = '/') => {
  window.__ = (text: string) => text
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/mailbox/:mailbox', name: 'mail-mailbox', component: { render: () => null } },
      {
        path: '/account/:accountId/print/:threadID',
        name: 'mail-print',
        component: { render: () => null },
      },
      { path: '/:pathMatch(.*)*', name: 'mail-thread', component: { render: () => null } },
    ],
  })
  await router.push(path)
  const Reader = {
    ...MailThread,
    render: () => null,
    setup: (props: unknown, context: never) =>
      // SAFETY: the props are MailThread's own, handed on as Vue handed them in.
      MailThread.setup?.(props as never, context),
  }
  app = createApp({ setup: () => () => draw(Reader) })
  app.use(router)
  app.provide('$user', { data: {} })
  app.provide('$dayjs', dayjs)
  document.body.appendChild(root)
  app.mount(root)
  return router
}

it('names a directly fetched conversation after async arrival and when the reused reader changes thread', async () => {
  query.current = reactive({ data: undefined, status: 'pending', refetch: async () => {} })
  const props = reactive<{
    mailbox: string
    threadID?: string
    threads: string[]
    marksSeen: boolean
  }>({ mailbox: 'inbox', threadID: 'one', threads: [], marksSeen: false })
  const router = await mount((reader) => h(reader, props))
  applyRouteMeta({ ...router.currentRoute.value, meta: { title: '[No Subject] | Mail' } })
  query.current.data = [mail('one', { subject: 'Friday planning' })]
  query.current.status = 'success'
  await nextTick()
  await nextTick()
  expect(document.title).toBe('Friday planning | Mail')
  applyRouteMeta({ ...router.currentRoute.value, meta: { title: 'Mail' } })
  expect(document.title).toBe('Friday planning | Mail')

  props.threadID = 'two'
  await nextTick()
  query.current.data = [mail('two', { subject: 'Travel confirmation' })]
  await nextTick()
  await nextTick()
  expect(document.title).toBe('Travel confirmation | Mail')

  props.threadID = 'three'
  await nextTick()
  query.current.data = [mail('three')]
  await nextTick()
  await nextTick()
  expect(document.title).toBe('[No subject] | Mail')

  applyRouteMeta({ ...router.currentRoute.value, meta: { title: 'Mail' } })
  props.threadID = undefined
  await nextTick()
  await nextTick()
  expect(document.title).toBe('Mail')
})

it('opens a thread from Spam whose mail was filed there without the junk mark', async () => {
  folders.ids = { junk: 'spam', trash: 'bin' }
  query.current = reactive({ data: undefined, status: 'pending', refetch: async () => {} })
  listed.messages = [
    mail('one', {
      subject: 'You have won',
      junk: 0,
      mailboxes: [fromPartial({ mailbox_id: 'spam' })],
    }),
  ]
  const router = await mount((reader) =>
    h(reader, { mailbox: 'spam', threadID: 'one', threads: [], marksSeen: false }),
  )
  applyRouteMeta({ ...router.currentRoute.value, meta: { title: 'Mail' } })
  await new Promise((resolve) => setTimeout(resolve))
  expect(router.currentRoute.value.name).toBe('mail-thread')
  expect(document.title).toBe('You have won | Mail')
})

it('opens a thread from Spam when the folders land after the pane has mounted', async () => {
  folders.ids = { junk: 'spam', trash: 'bin' }
  folders.landed = false
  query.current = reactive({ data: undefined, status: 'pending', refetch: async () => {} })
  listed.messages = [
    mail('one', {
      subject: 'You have won',
      junk: 1,
      mailboxes: [fromPartial({ mailbox_id: 'spam' })],
    }),
  ]
  const router = await mount((reader) =>
    h(reader, { mailbox: 'spam', threadID: 'one', threads: [], marksSeen: false }),
  )
  applyRouteMeta({ ...router.currentRoute.value, meta: { title: 'Mail' } })
  await new Promise((resolve) => setTimeout(resolve))
  folders.landed = true
  await new Promise((resolve) => setTimeout(resolve))
  expect(router.currentRoute.value.name).toBe('mail-thread')
  expect(document.title).toBe('You have won | Mail')
})

describe('a thread the list may not hold', () => {
  const PROPS_CHANGED = 8
  const list = reactive<{ threadID: string; loading: boolean; row?: { thread_id: string } }>({
    threadID: 'one',
    loading: true,
  })
  const open = async (
    start: { loading: boolean; messages?: Partial<Mail>[] } = { loading: true },
  ) => {
    window.__ = (text: string) => text
    list.threadID = 'one'
    list.loading = start.loading
    listed.messages = start.messages
    list.row = start.messages && { thread_id: 'one' }
    query.current = reactive({ data: undefined, status: 'pending', refetch: async () => {} })
    await mount(
      (reader) => (
        openBlock(),
        createBlock(
          reader,
          {
            mailbox: 'inbox',
            threadID: list.threadID,
            threads: [],
            threadsLoading: list.loading,
            listed: list.row,
            marksSeen: false,
          },
          null,
          PROPS_CHANGED,
          ['threadID', 'threadsLoading', 'listed'],
        )
      ),
    )
    await nextTick()
  }

  it('opens the conversation at once, from the folder it is opened in, list or no list', async () => {
    await open()
    expect(threadReads).toEqual([{ account: 'alice@example.com', thread_id: 'one', view: 'inbox' }])
  })

  it('opens no conversation but the one it steps to', async () => {
    await open({ loading: false, messages: [mail('one', { subject: 'Friday planning' })] })

    list.threadID = 'two'
    listed.messages = [mail('two', { subject: 'Travel confirmation' })]
    list.row = { thread_id: 'two' }
    await nextTick()
    await nextTick()
    expect(threadReads.map((read) => read.thread_id)).toEqual(['one', 'two'])
  })

  it('reads the conversation again when the list reads its rows again', async () => {
    const refetch = vi.fn(async () => {})
    await open({ loading: false, messages: [mail('one', { subject: 'Friday planning' })] })
    query.current = reactive({
      data: [mail('one', { subject: 'Friday planning' })],
      status: 'success',
      refetch,
    })

    rereads.length = 0
    list.row = { thread_id: 'one' }
    await vi.waitFor(() =>
      expect(rereads).toEqual([expect.objectContaining({ thread_id: 'one', contents: false })]),
    )
  })

  it('reads the conversation again only once the writes on their way are in', async () => {
    const refetch = vi.fn(async () => {})
    await open({ loading: false, messages: [mail('one', { subject: 'Friday planning' })] })
    query.current = reactive({
      data: [mail('one', { subject: 'Friday planning' })],
      status: 'success',
      refetch,
    })
    let land!: () => void
    writes.settled = new Promise<void>((resolve) => (land = resolve))

    rereads.length = 0
    list.row = { thread_id: 'one' }
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(rereads).toEqual([])

    land()
    await vi.waitFor(() => expect(rereads).toHaveLength(1))
    writes.settled = Promise.resolve()
  })
})

describe('printing the conversation', () => {
  const invoiceMail = (name: string, fields: Partial<Mail> = {}) =>
    mail(name, {
      thread_id: 'invoice',
      subject: 'Invoice for October',
      from_name: 'Bob Lee',
      recipients: [{ type: 'To', email: 'alice@example.com', display_name: 'Alice' }],
      html_body: '<p>Here it is.</p>',
      ...fields,
    })
  const conversation = [
    invoiceMail('question'),
    invoiceMail('answer', {
      from_name: 'Alice',
      from_email: 'alice@example.com',
      recipients: [
        { type: 'To', email: 'bob@example.com', display_name: 'Bob Lee' },
        { type: 'Bcc', email: 'cy@example.com', display_name: 'Cy' },
      ],
      html_body: '<p>Thanks.</p>',
      received_at: '2026-10-30T09:00:00Z',
    }),
    invoiceMail('unsent', { from_email: 'alice@example.com', draft: 1, html_body: '<p>Draft</p>' }),
  ]

  const open = async ({ readonly = false } = {}) => {
    query.current = reactive({ data: conversation, status: 'success', refetch: async () => {} })
    await mount(
      (reader) =>
        h(reader, {
          mailbox: 'inbox',
          threadID: 'invoice',
          threads: [],
          marksSeen: false,
          readonly,
        }),
      '/mail/inbox/invoice',
    )
    await nextTick()
    await nextTick()
  }
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { key: 'p', cancelable: true, ...init })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  const opened = () => vi.mocked(window.open).mock.calls.map((call) => String(call[0]))
  beforeEach(() => vi.spyOn(window, 'open').mockReturnValue(null))
  afterEach(() => vi.mocked(window.open).mockRestore())

  it('opens the print page of the conversation, as its folder lists it, on Ctrl+P', async () => {
    await open()

    expect(press({ ctrlKey: true })).toBe(true)
    expect(opened()).toEqual(['/account/alice@example.com/print/invoice?view=inbox'])
  })

  it('prints on ⌘P on a Mac, where Ctrl+P is left to the browser', async () => {
    platform.mac = true
    await open()

    expect(press({ ctrlKey: true })).toBe(false)
    expect(opened()).toEqual([])
    expect(press({ metaKey: true })).toBe(true)
    expect(opened()).toHaveLength(1)
  })

  it('passes over a keydown with no key, and still prints on the next Ctrl+P', async () => {
    await open()
    const errors: unknown[] = []
    const onError = (event: ErrorEvent) => {
      errors.push(event.error)
      event.preventDefault()
    }
    window.addEventListener('error', onError)
    window.dispatchEvent(new Event('keydown'))
    window.removeEventListener('error', onError)

    expect(errors).toEqual([])
    expect(press({ ctrlKey: true })).toBe(true)
  })

  it('leaves Ctrl+P to the browser in a read-only thread', async () => {
    await open({ readonly: true })

    expect(press({ ctrlKey: true })).toBe(false)
    expect(opened()).toEqual([])
  })

  it('leaves Ctrl+P to the browser while a dialog is open over the thread', async () => {
    await open()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)

    expect(press({ ctrlKey: true })).toBe(false)
    expect(opened()).toEqual([])
  })
})
