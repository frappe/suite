import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { routes } from '@/apps/mail/routes'
import { closeThreadNotifications } from '@/apps/mail/utils/threadNotifications'

function showing(...paths: string[]) {
  const shown = paths.map((path) => ({
    data: { url: `${window.location.origin}${path}` },
    close: vi.fn(),
  }))
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ getNotifications: async () => shown }) },
  })
  return shown
}

afterEach(() => Reflect.deleteProperty(navigator, 'serviceWorker'))

describe('closeThreadNotifications', () => {
  it("closes a read conversation's notifications in that account, from any of its folders", async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/mail', children: routes }],
    })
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
