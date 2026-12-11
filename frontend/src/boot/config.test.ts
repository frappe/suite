import { describe, expect, it, vi } from 'vitest'

import { api, client } from '@/api'

import './config'

vi.hoisted(() => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ exc_type: 'MailAccountRefusedError' }), { status: 403 })
})

describe('Mail transport failures', () => {
  it('tells a person whose account the mail server refuses that mail is turned off for it', async () => {
    await expect(client.query(api.mail.mailboxes.list, { account: 'a1' })).rejects.toMatchObject({
      type: 'MailAccountRefusedError',
      message: 'Mail is turned off for your account. Contact your administrator.',
    })
  })
})
