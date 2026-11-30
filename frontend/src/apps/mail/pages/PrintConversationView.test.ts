import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'

import PrintConversationView from '@/apps/mail/pages/PrintConversationView.vue'
import { contents } from '@/apps/mail/utils/conversationContent'

// The server: a conversation of `count` messages, and every read of content asked of it.
const server = vi.hoisted(() => ({
  count: 3,
  bodies: new Map<string, string>(),
  reads: new Array<string[]>(),
  fails: false,
  // Whose images the account holds back (see useRemoteImageRule).
  blocked: new Set<string>(['bob@example.com']),
  // SAFETY: widens the empty start; a test sets the fields it gives a message.
  extra: {} as Record<string, unknown>,
}))
vi.mock('@/apps/mail/utils/accountScope', () => ({
  useAccountScope: () => ({
    identities: { value: { refetch: async () => [] } },
    screenedAddresses: { value: { refetch: async () => [] } },
  }),
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({ globalScreenedAddresses: { refetch: async () => [] } }),
}))
vi.mock('@/apps/mail/utils/remoteImages', () => ({
  useRemoteImageRule: () => ({ blocksImagesFrom: (email: string) => server.blocked.has(email) }),
}))
const entry = (i: number) => ({
  id: `m${i}`,
  received_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  seen: 1,
  draft: 0,
  flagged: 0,
  junk: 0,
  unscreened: 0,
  mailbox_ids: ['inbox'],
})
const content = (id: string) => ({
  name: `acct|${id}`,
  id,
  thread_id: 't',
  message_id: null,
  in_reply_to: null,
  from_name: 'Bob',
  from_email: 'bob@example.com',
  subject: 'Release',
  received_at: '2026-01-01T00:00:00Z',
  has_body: 1,
  clipped: 0,
  reacts_with: [],
  mailing_list: 0,
  html_body: server.bodies.get(id) ?? `<p>Body of ${id}</p>`,
  text_body: '',
  preview: '',
  recipients: [],
  reply_to: [],
  attachments: [],
  dsn_blob_id: null,
  ...server.extra,
})
vi.mock('@/api', async (original) => {
  const actual = await original<typeof import('@/api')>()
  return {
    ...actual,
    client: {
      ...actual.client,
      query: async (reference: unknown, input: { ids?: string[] }) => {
        if (reference === actual.api.mail.threads.open) {
          if (server.fails) throw new Error('down')
          return {
            thread_id: 't',
            subject: 'Release',
            index: [
              ...Array.from({ length: server.count }, (_, i) => entry(i)),
              { ...entry(server.count), id: 'draft', draft: 1 },
            ],
            messages: [],
          }
        }
        if (reference === actual.api.mail.messages.read) {
          server.reads.push(input.ids ?? [])
          return (input.ids ?? []).map(content)
        }
        return []
      },
    },
  }
})

let app: App | undefined
const root = document.createElement('div')
beforeEach(() => {
  window.__ = (text: string, args?: string[]) =>
    args ? text.replace(/\{(\d+)\}/g, (_, i) => args[Number(i)]) : text
  vi.spyOn(window, 'print').mockImplementation(() => {})
  server.count = 3
  server.bodies.clear()
  server.reads.length = 0
  server.fails = false
  server.extra = {}
})
afterEach(() => {
  app?.unmount()
  root.remove()
  contents.clear()
  document.querySelectorAll('[role="dialog"]').forEach((dialog) => dialog.remove())
  vi.restoreAllMocks()
})

const open = async () => {
  app = createApp({ render: () => h(PrintConversationView, { accountId: 'acct', threadID: 't' }) })
  app.config.globalProperties.__ = window.__
  document.body.appendChild(root)
  app.mount(root)
  await settle()
}
const settle = async () => {
  for (let turn = 0; turn < 20; turn++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}
const articles = () => [...root.querySelectorAll('article')]

it('prints every message but the drafts, each read whole, once their bodies are in', async () => {
  await open()

  expect(articles()).toHaveLength(3)
  expect(server.reads).toEqual([['m0', 'm1', 'm2']])
  expect(window.print).toHaveBeenCalledTimes(1)
})

it('asks which messages of a long conversation to print, and prints the newest five hundred', async () => {
  server.count = 3000
  await open()
  expect(window.print).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('This conversation has 3,000 messages')

  const print = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === 'Print',
  )!
  print.click()
  await settle()

  expect(root.textContent).toContain('Messages 2,501–3,000 of 3,000')
  expect(articles()).toHaveLength(500)
  expect(server.reads).toHaveLength(20)
  expect(server.reads[0][0]).toBe('m2500')
  expect(window.print).toHaveBeenCalledTimes(1)
})

it("keeps a hostile message's styles, scripts and fixed boxes inside its own body", async () => {
  server.bodies.set(
    'm1',
    '<style>body, article { display: none }</style><script>window.hacked = 1</script>' +
      '<div style="position: fixed; inset: 0">cover</div>',
  )
  await open()

  const hostile = articles()[1].querySelector('.printed-body')!
  expect(hostile.shadowRoot?.textContent).toContain('cover')
  expect(hostile.shadowRoot?.querySelector('script')).toBeNull()
  expect(hostile.shadowRoot?.querySelector('style')?.textContent).toContain(
    'position: static !important',
  )
  // Nothing of it reached the page: no rule outside its shadow root, no script run.
  expect(root.querySelectorAll('style')).toHaveLength(0)
  expect('hacked' in window).toBe(false)
  expect(articles()[0].querySelector('.printed-body')!.shadowRoot?.textContent).toContain(
    'Body of m0',
  )
})

// Measured at 1.6 s here (wayfinder/mail-large-conversations/implementation.md, stage 5); the bound
// leaves room for a slower machine.
it('prints five hundred messages within five seconds', async () => {
  server.count = 500
  const started = performance.now()
  await open()

  expect(articles()).toHaveLength(500)
  expect(window.print).toHaveBeenCalledTimes(1)
  expect(performance.now() - started).toBeLessThan(5000)
})

it('names each kind of recipient on its line, and the files that came with a message', async () => {
  server.count = 1
  server.extra = {
    recipients: [
      { type: 'To', email: 'ana@example.com', display_name: 'Ana' },
      { type: 'Cc', email: 'raj@example.com', display_name: 'Raj' },
    ],
    attachments: [
      {
        filename: 'plan.pdf',
        blob_id: 'b',
        type: 'application/pdf',
        size: 1,
        disposition: 'attachment',
      },
      { filename: 'logo.png', blob_id: 'c', type: 'image/png', size: 1, disposition: 'inline' },
    ],
  }
  await open()

  const header = articles()[0].textContent ?? ''
  expect(header).toContain('To: Ana')
  expect(header).toContain('Cc: Raj')
  expect(header).not.toContain('To: Ana, Raj')
  expect(header).toContain('Attachments: plan.pdf')
  expect(header).not.toContain('logo.png')
})

it('says so when the conversation could not be read, and reads it again on asking', async () => {
  server.count = 1
  server.fails = true
  await open()
  expect(root.textContent).toContain('couldn’t be loaded')
  expect(root.textContent).not.toContain('Loading the conversation')

  server.fails = false
  ;[...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Try again'))!.click()
  await settle()

  expect(articles()).toHaveLength(1)
  expect(window.print).toHaveBeenCalledTimes(1)
})
