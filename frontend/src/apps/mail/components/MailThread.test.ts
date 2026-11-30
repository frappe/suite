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
// Every conversation the pane opens: a read goes out each time its input turns to a new value, as
// the real observer's does.
const threadReads = vi.hoisted(() => new Array<{ thread_id: string }>())
// What the server holds of the conversation, while the test sets no answer of its own.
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
    // The conversation read again while open (see readAgain), each ask kept for a test to read.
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
    // The writes on their way, which a reread of the open conversation waits for.
    writesSettled: () => writes.settled,
  }
})
// The print dialog is the browser's; what the thread hands it is what these tests read.
const printing = vi.hoisted(() => ({
  printMessages: vi.fn<(subject: string, messages: readonly PrintedMessage[]) => void>(),
}))
vi.mock('@/apps/mail/utils/printMail', () => printing)
// The print chord is ⌘P on a Mac and Ctrl+P elsewhere.
const platform = vi.hoisted(() => ({ mac: false }))
vi.mock('@/apps/mail/utils', async (original) => ({
  ...(await original<typeof import('@/apps/mail/utils')>()),
  get isMac() {
    return platform.mac
  },
}))
// The reader's own addresses: their own mail is never held back.
const own = vi.hoisted(() => ({ identities: new Array<{ email: string }>() }))
// The account's folders by role, for the tests that open a thread from one, and whether the pane
// has read them yet: its own read of them lands after it mounts.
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

// A message as the conversation hands it over: on its own thread, from Bob, unless told.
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

// The pane's real setup and fetch lifecycle without its markup, which would bring every mail control
// along: `draw` renders it as its owner does, under a router at `path`.
const mount = async (draw: (reader: Component) => VNode, path = '/') => {
  window.__ = (text: string) => text
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      // The list a thread with nothing to show goes back to.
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
  // A bounce to the list is a navigation, which settles after the pane's own updates.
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
  // A bounce to the list is a navigation, which settles after the pane's own updates.
  await new Promise((resolve) => setTimeout(resolve))
  folders.landed = true
  await new Promise((resolve) => setTimeout(resolve))
  expect(router.currentRoute.value.name).toBe('mail-thread')
  expect(document.title).toBe('You have won | Mail')
})

describe('a thread the list may not hold', () => {
  // Vue's PatchFlags.PROPS: the vnode's props named in its dynamic list may change.
  const PROPS_CHANGED = 8
  // The pane as a list mounts it: the open thread's row, if the list has one, comes with the list.
  const list = reactive<{ threadID: string; loading: boolean; row?: { thread_id: string } }>({
    threadID: 'one',
    loading: true,
  })
  // `messages`: what the server holds of the conversation, which the list has a row for.
  const open = async (
    start: { loading: boolean; messages?: Partial<Mail>[] } = { loading: true },
  ) => {
    window.__ = (text: string) => text
    list.threadID = 'one'
    list.loading = start.loading
    listed.messages = start.messages
    list.row = start.messages && { thread_id: 'one' }
    query.current = reactive({ data: undefined, status: 'pending', refetch: async () => {} })
    // Rendered as a compiled template renders it (MailboxView's): only its changed props, set one by
    // one in the order they are written there. Plain `h()` would not do: on a full diff Vue sets
    // Boolean props such as `threadsLoading` last, after `messages`, which hides that order, and
    // these tests would pass without the pane waiting for its props to settle.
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
    // The list read again hands the pane a new row for the same conversation.
    list.row = { thread_id: 'one' }
    // Without the content the reader holds already.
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
    // A star set from the pane patches its row before the write reaches the server.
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
  // Says whether the browser was kept from printing the page itself.
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { key: 'p', cancelable: true, ...init })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  // The print page, opened in a window of its own (see PrintConversationView), and where it goes.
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

  // Chrome sends a keydown with no key when it autofills a field.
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

  // A dialog or the attachment viewer over the thread is what the reader is looking at.
  it('leaves Ctrl+P to the browser while a dialog is open over the thread', async () => {
    await open()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)

    expect(press({ ctrlKey: true })).toBe(false)
    expect(opened()).toEqual([])
  })
})
