import { describe, expect, it, vi } from 'vitest'

vi.mock('@/api', () => ({
  api: { mail: { screener: { allow: 'allow' } } },
  client: { mutation: vi.fn(() => new Promise(() => {})) },
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({
    accountId: 'acc',
    mailboxes: { refetch: () => Promise.resolve() },
    userResource: { data: { accounts: [{ id: 'acc', enable_screening: 1 }] } },
  }),
}))
vi.mock('@/apps/mail/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/mail/utils')>()),
  raiseToast: vi.fn(),
}))
vi.stubGlobal('__', (text: string) => text)

describe('a trusted domain on the Screener', () => {
  it('stops its senders waiting, but not its subdomains’ senders', async () => {
    const screener = (await import('./useScreener')).useScreener()
    const senders = ['a@frappe.io', 'b@discuss.frappe.io']

    void screener.allow(['@frappe.io'])

    expect(screener.waitingSenders({ unscreened: 1, unscreened_senders: senders })).toEqual([
      'b@discuss.frappe.io',
    ])
  })
})
