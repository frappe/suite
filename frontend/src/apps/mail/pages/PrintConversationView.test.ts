import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'

import PrintConversationView from '@/apps/mail/pages/PrintConversationView.vue'
import { contents } from '@/apps/mail/utils/conversationContent'

// The server: a conversation of `count` messages, and every read of content asked of it.
const server = vi.hoisted(() => ({
  count: 3,
  bodies: new Map<string, string>(),
  reads: new Array<string[]>(),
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
})
vi.mock('@/api', async (original) => {
  const actual = await original<typeof import('@/api')>()
  return {
    ...actual,
    client: {
      ...actual.client,
      query: async (reference: unknown, input: { ids?: string[] }) => {
        if (reference === actual.api.mail.threads.open)
          return {
            thread_id: 't',
            subject: 'Release',
            index: [
              ...Array.from({ length: server.count }, (_, i) => entry(i)),
              { ...entry(server.count), id: 'draft', draft: 1 },
            ],
            messages: [],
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
