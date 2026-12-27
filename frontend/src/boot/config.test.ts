import { describe, expect, it, vi } from 'vitest'

import { api, client } from '@/api'

import './config'

const refusal = vi.hoisted(() => {
  const refusal = { exc_type: 'MailAccountRefusedError' }
  globalThis.fetch = async () => new Response(JSON.stringify(refusal), { status: 403 })
  return refusal
})

describe('Mail transport failures', () => {
  it('tells a person whose account the mail server refuses that mail is turned off for it', async () => {
    await expect(client.query(api.mail.mailboxes.list, { account: 'a1' })).rejects.toMatchObject({
      type: 'MailAccountRefusedError',
      message: 'Mail is turned off for your account. Contact your administrator.',
    })
  })
})

it('sends an open app to setup once two-factor is due, but leaves the setup and join pages be', async () => {
  refusal.exc_type = 'EnrollmentRequired'
  const assign = vi.fn()
  const page = { ...window.location, assign }
  vi.spyOn(window, 'location', 'get').mockReturnValue(page)
  for (const pathname of ['/drive', '/suite/security-setup', '/join/a-key']) {
    page.pathname = pathname
    await expect(client.query(api.mail.mailboxes.list, { account: 'a1' })).rejects.toThrow()
  }
  expect(assign.mock.calls).toEqual([['/suite/security-setup']])
})
