import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { routes } from '@/apps/mail/routes'
import { closeReadElsewhere, closeThreadNotifications } from '@/apps/mail/utils/threadNotifications'

type Thread = { account: string; thread_id: string }
const server = vi.hoisted<{ read: Thread[]; asked: unknown[] }>(() => ({ read: [], asked: [] }))

vi.mock('@/api', () => ({
  api: { mail: { threads: { read: 'mail.get_read_threads' } } },
  client: {
    query: async (_ref: unknown, input: { threads: unknown }) => {
      server.asked.push(input.threads)
      return server.read
    },
  },
}))

function showing(...paths: string[]) {
  const shown = paths.map((path) => ({
    data: { url: `${window.location.origin}${path}` },
    close: vi.fn(),
  }))
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistrations: async () => [{ getNotifications: async () => shown }] },
  })
  return shown
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker')
  server.read = []
  server.asked = []
})

const mailRouter = () =>
  createRouter({ history: createMemoryHistory(), routes: [{ path: '/mail', children: routes }] })

describe('closeThreadNotifications', () => {
  it("closes a read conversation's notifications in that account, from any of its folders", async () => {
    const router = mailRouter()
    const [inInbox, inOtherFolder, otherThread, otherAccount] = showing(
      '/mail/account/ih/mailbox/a/t1',
      '/mail/account/ih/mailbox/da/t1',
      '/mail/account/ih/mailbox/a/t2',
      '/mail/account/q9/mailbox/a/t1',
    )

    closeThreadNotifications(router, 'ih', ['t1'])
    await vi.waitFor(() => expect(inInbox!.close).toHaveBeenCalled())

    expect(inOtherFolder!.close).toHaveBeenCalled()
    expect(otherThread!.close).not.toHaveBeenCalled()
    expect(otherAccount!.close).not.toHaveBeenCalled()
  })
})

describe('closeReadElsewhere', () => {
  it('asks the server about the conversations shown and closes those read since', async () => {
    const [readHere, stillUnread, readInOtherAccount] = showing(
      '/mail/account/ih/mailbox/a/t1',
      '/mail/account/ih/mailbox/a/t2',
      '/mail/account/q9/mailbox/a/t3',
      '/calendar/event/e1',
    )
    server.read = [
      { account: 'ih', thread_id: 't1' },
      { account: 'q9', thread_id: 't3' },
    ]

    await closeReadElsewhere(mailRouter())

    expect(server.asked).toEqual([
      [
        { account: 'ih', thread_id: 't1' },
        { account: 'ih', thread_id: 't2' },
        { account: 'q9', thread_id: 't3' },
      ],
    ])
    expect(readHere!.close).toHaveBeenCalled()
    expect(readInOtherAccount!.close).toHaveBeenCalled()
    expect(stillUnread!.close).not.toHaveBeenCalled()
  })

  it('asks nothing when no mail notification is shown', async () => {
    showing('/calendar/event/e1')

    await closeReadElsewhere(mailRouter())

    expect(server.asked).toEqual([])
  })
})
