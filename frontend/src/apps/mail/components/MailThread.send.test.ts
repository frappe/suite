import dayjs from 'dayjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import MailThread from '@/apps/mail/components/MailThread.vue'
import { createDraftCopy } from '@/apps/mail/composables/useDraftRecovery'
import { useThreadReload } from '@/apps/mail/composables/useThreadReload'
import type { Mail, MailCopy } from '@/apps/mail/types'
import { contents } from '@/apps/mail/utils/conversationContent'
import { writeDraftCopy } from '@/apps/mail/utils/draftCopies'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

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
const composeWindow = vi.hoisted(() => ({ close: () => {} }))
vi.mock('@/apps/mail/components/SendMail.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      emits: ['update:modelValue'],
      setup(_, { emit, expose }) {
        composeWindow.close = () => emit('update:modelValue', false)
        expose({ passOn: () => ({ html_body: '<p>Typed in the window</p>', restored: true }) })
        return () => null
      },
    }),
  }
})
vi.mock('@/apps/mail/components/lazyComposeEditor', async () => ({
  LazyComposeMailEditor: (await import('@/apps/mail/components/ComposeMailEditor.vue')).default,
}))
vi.mock('@/apps/mail/components/ComposeMailEditor.vue', async () => {
  const { defineComponent, h, watchEffect } = await import('vue')
  return {
    default: defineComponent({
      props: {
        mailDetails: { type: Object, default: undefined },
        showSent: { type: Function, default: undefined },
      },
      emits: ['popOut'],
      setup(props, { emit }) {
        watchEffect(() => {
          if (props.mailDetails && props.showSent)
            // SAFETY: MailThread passes showSent as an async function of no arguments.
            composers.set(props.mailDetails.name, props.showSent as () => Promise<void>)
        })
        return () =>
          h(
            'div',
            { 'data-composer': '', onClick: () => emit('popOut', props.mailDetails) },
            props.mailDetails?.html_body,
          )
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

const query = vi.hoisted(() => ({
  current: {
    // SAFETY: widens the empty start; each test sets the rows it answers with.
    data: undefined as unknown,
    status: 'success',
    refetch: async () => {},
  },
}))
const threadAsked = vi.hoisted(() => ({ answer: async (): Promise<unknown[]> => [] }))
vi.mock('@/api', async (original) => {
  const actual = await original<typeof import('@/api')>()
  const { conversationQuery } = await import('@/apps/mail/utils/conversation.test-support')
  return {
    ...actual,
    client: { ...actual.client, query: () => threadAsked.answer() },
    useQuery: (reference: unknown, input: () => { thread_id?: string } | false) =>
      reference === actual.api.mail.threads.open
        ? conversationQuery(
            () => query.current,
            input,
            () => threadAsked.answer(),
          )
        : query.current,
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
vi.mock('@/apps/mail/composables/useUnsubscribe', () => ({
  useUnsubscribe: () => ({
    offers: () => false,
    isUnsubscribed: () => false,
    unsubscribe: () => {},
  }),
}))
vi.mock('@/apps/mail/composables/useMessageReactions', () => ({
  useMessageReactions: () => ({ reactionsOn: () => [], react: () => {} }),
}))

let app: App | undefined
const root = document.createElement('div')
beforeEach(() => {
  actedOn.clear()
  composers.clear()
  threadAsked.answer = async () => []
})
afterEach(() => {
  contents.clear()
  app?.unmount()
  root.remove()
})

const message = (name: string, fields: Partial<Mail> = {}) => ({
  id: name,
  name,
  thread_id: 'one',
  subject: 'Trail map for Saturday',
  seen: 1,
  draft: 0,
  from_email: 'bob@example.com',
  recipients: [],
  reply_to: [],
  attachments: [],
  mailboxes: [{ mailbox_id: 'inbox', mailbox_name: 'Inbox' }],
  received_at: '2026-10-30T08:00:00Z',
  html_body: `<p>${name}</p>`,
  ...fields,
})

const pane = reactive({ threadID: 'one' })
const openThread = async (mailbox = 'inbox'): Promise<Router> => {
  pane.threadID = 'one'
  window.__ = (text: string) => text
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/mail/:mailbox', name: 'mail-mailbox', component: { render: () => null } },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(`/mail/${mailbox}/one`)
  app = createApp({
    setup: () => () =>
      h(MailThread, { mailbox, threadID: pane.threadID, threads: [], marksSeen: false }),
  })
  app.config.globalProperties.__ = window.__
  app.use(router)
  app.provide('$user', { data: { name: 'maya@example.com' } })
  app.provide('$dayjs', dayjs)
  document.body.appendChild(root)
  app.mount(root)
  await nextTick()
  await nextTick()
  return router
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const foldersOf = (mail: Mail) =>
  Object.fromEntries(
    [mail, ...(mail.duplicates ?? [])].map((copy: MailCopy) => [
      copy.id,
      copy.mailboxes.map((mailbox) => mailbox.mailbox_id),
    ]),
  )

it('keeps each copy of a reply to yourself in its own folders once its delivered copy lands', async () => {
  const sent = message('sent', {
    from_email: 'alice@example.com',
    mailboxes: [{ mailbox_id: 'sent', mailbox_name: 'Sent' }],
    received_at: '2026-10-30T09:00:00Z',
  })
  query.current = reactive({
    data: [message('bob'), sent],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()

  query.current.data = [
    message('bob'),
    {
      ...sent,
      id: 'delivered',
      name: 'delivered',
      seen: 0,
      mailboxes: [{ mailbox_id: 'inbox', mailbox_name: 'Inbox' }],
      duplicates: [fromPartial<MailCopy>(sent)],
    },
  ]
  await settle()

  expect(foldersOf(actedOn.get('sent')!)).toEqual({ sent: ['sent'], delivered: ['inbox'] })
})

it('leaves the thread the reader moved to while the reply was being sent as it is', async () => {
  query.current = reactive({
    data: [message('draft', { draft: 1, mailboxes: [{ mailbox_id: 'drafts', mailbox_name: '' }] })],
    status: 'success',
    refetch: async () => {},
  })
  const router = await openThread('drafts')
  const showSent = composers.get('draft')!

  pane.threadID = 'two'
  await settle()
  await showSent()
  await settle()

  expect(router.currentRoute.value.name).not.toBe('mail-mailbox')
})

const cards = () =>
  [...root.querySelectorAll<HTMLElement>('[data-mail-name]')].map((card) => card.dataset.mailName)
const composerShown = () => root.querySelector('[data-composer]') !== null
const isOpen = (name: string) => {
  let node: HTMLElement | null = root.querySelector(`[data-mail-name="${name}"] [data-body]`)
  if (!node) return false
  for (; node && node !== root; node = node.parentElement)
    if (node.style.display === 'none') return false
  return true
}
const reply = message('reply', {
  from_email: 'alice@example.com',
  mailboxes: [{ mailbox_id: 'sent', mailbox_name: 'Sent' }],
  received_at: '2026-10-30T10:00:00Z',
})
const draftOfReply = message('draft', {
  from_email: 'alice@example.com',
  draft: 1,
  mailboxes: [{ mailbox_id: 'drafts', mailbox_name: 'Drafts' }],
  received_at: '2026-10-30T09:30:00Z',
})

it('opens a draft with the words this device kept, when they never reached the server', async () => {
  writeDraftCopy({
    key: 'k1',
    user: 'maya@example.com',
    account: 'alice@example.com',
    ids: ['draft'],
    savedAt: Date.now(),
    uploading: [],
    mail: { html_body: '<p>Written offline</p>' },
  })
  query.current = reactive({
    data: [message('bob'), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()
  expect(root.querySelector('[data-composer]')?.textContent).toBe('<p>Written offline</p>')
  localStorage.clear()
})

it('opens a draft as it was last saved here, when the conversation was read before that save', async () => {
  const saved = createDraftCopy(() => ({ account: 'alice@example.com', key: 'k2' }))
  saved.noteSaved({ mail: { html_body: '<p>Saved just now</p>' }, ids: ['draft-2', 'draft'] })
  query.current = reactive({
    data: [message('bob'), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()
  expect(root.querySelector('[data-composer]')?.textContent).toBe('<p>Saved just now</p>')
  saved.drop()
})

it('takes back what was typed in the window when it closes', async () => {
  query.current = reactive({
    data: [message('bob'), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()
  root.querySelector<HTMLElement>('[data-composer]')?.click()
  await nextTick()
  expect(root.querySelector('[data-composer]')).toBeNull()
  composeWindow.close()
  await nextTick()
  expect(root.querySelector('[data-composer]')?.textContent).toBe('<p>Typed in the window</p>')
})

it('puts the sent reply where its composer was', async () => {
  query.current = reactive({
    data: [message('bob'), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()
  expect(composerShown()).toBe(true)

  threadAsked.answer = async () => [message('bob'), reply]
  await composers.get('draft')!()
  await settle()

  expect(composerShown()).toBe(false)
  expect(cards()).toEqual(['bob', 'reply'])
  expect(isOpen('reply')).toBe(true)
})

it('puts a message that arrives while a reply is being written above the reply', async () => {
  query.current = reactive({
    data: [message('bob'), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()

  query.current.data = [
    message('bob'),
    message('carol', { from_email: 'carol@example.com', received_at: '2026-10-30T09:45:00Z' }),
    draftOfReply,
  ]
  await settle()

  expect(cards()).toEqual(['bob', 'carol', 'draft'])
})

it('puts the sent reply last when a draft left earlier in the thread is still there', async () => {
  const earlier = message('earlier', {
    from_email: 'alice@example.com',
    draft: 1,
    mailboxes: [{ mailbox_id: 'drafts', mailbox_name: 'Drafts' }],
    received_at: '2026-10-30T08:30:00Z',
  })
  const carol = message('carol', {
    from_email: 'carol@example.com',
    received_at: '2026-10-30T09:00:00Z',
  })
  query.current = reactive({
    data: [message('bob'), earlier, carol, draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()

  threadAsked.answer = async () => [message('bob'), earlier, carol, reply]
  await composers.get('draft')!()
  await settle()

  expect(cards()).toEqual(['bob', 'earlier', 'carol', 'reply'])
})

it('leaves the messages above the reply open as the reader had them', async () => {
  query.current = reactive({
    data: [message('first'), message('bob', { received_at: '2026-10-30T09:00:00Z' }), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()
  expect(isOpen('first')).toBe(false)
  root.querySelector<HTMLElement>('[data-mail-name="first"]')!.click()
  await settle()
  expect(isOpen('first')).toBe(true)
  expect(isOpen('bob')).toBe(true)

  threadAsked.answer = async () => [
    message('first'),
    message('bob', { received_at: '2026-10-30T09:00:00Z' }),
    reply,
  ]
  await composers.get('draft')!()
  await settle()

  expect(cards()).toEqual(['first', 'bob', 'reply'])
  expect(isOpen('first')).toBe(true)
  expect(isOpen('bob')).toBe(true)
})

it('goes back to the folder when a draft that was the whole pane is sent off to a thread of its own', async () => {
  query.current = reactive({
    data: [{ ...draftOfReply, mailboxes: [{ mailbox_id: 'drafts', mailbox_name: 'Drafts' }] }],
    status: 'success',
    refetch: async () => {},
  })
  const router = await openThread('drafts')

  threadAsked.answer = async () => []
  await composers.get('draft')!()
  await settle()

  expect(router.currentRoute.value.name).toBe('mail-mailbox')
  expect(router.currentRoute.value.params.mailbox).toBe('drafts')
})

it('rebuilds when its thread is asked to, so a send undone elsewhere comes back as a draft', async () => {
  query.current = reactive({
    data: [message('bob'), reply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()
  expect(composerShown()).toBe(false)

  useThreadReload().requestThreadReload('one')
  await settle()
  query.current.data = [
    message('bob'),
    { ...reply, draft: 1, mailboxes: [{ mailbox_id: 'drafts', mailbox_name: 'Drafts' }] },
  ]
  await settle()

  expect(composerShown()).toBe(true)
})

it('rebuilds from fresh rows when it comes back to a thread asked for while it was away', async () => {
  useThreadReload().requestThreadReload('one')
  query.current = reactive({
    data: [message('bob'), draftOfReply],
    status: 'success',
    refetch: async () => {},
  })
  await openThread()

  query.current.data = [message('bob'), reply]
  await settle()

  expect(cards()).toEqual(['bob', 'reply'])
  expect(composerShown()).toBe(false)
})
