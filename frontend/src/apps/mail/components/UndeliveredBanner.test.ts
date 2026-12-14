import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, type App } from 'vue'

import UndeliveredBanner from '@/apps/mail/components/UndeliveredBanner.vue'
import type { RecipientState, Submission } from '@/apps/mail/utils/submission'
import { translate } from '@/platform/translation'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const apps: App[] = []
afterEach(() => apps.splice(0).forEach((app) => app.unmount()))

const recipient = (email: string, fields: Partial<RecipientState>) =>
  fromPartial<RecipientState>({ email, status: 'failed', suppressed: false, ...fields })

const mount = (recipients: RecipientState[]) => {
  const root = document.createElement('div')
  const app = createApp({
    render: () =>
      h(UndeliveredBanner, {
        submission: fromPartial<Submission>({ id: 'sub1', recipients_status: recipients }),
        account: 'account',
      }),
  })
  app.config.globalProperties.__ = translate
  app.mount(root)
  apps.push(app)
  return root
}

describe('a sent message not delivered to everyone', () => {
  it('says plainly why an address suppressed after a hard bounce was not sent to', () => {
    const suppressed = '550 5.1.1 Recipient address suppressed after a hard bounce'
    const missing = '550 5.1.2 Mailbox does not exist.'
    const root = mount([
      recipient('gone@example.com', { reason: suppressed, suppressed: true }),
      recipient('missing@example.com', { reason: missing }),
      recipient('bob@example.com', { status: 'delivered' }),
    ])

    const text = root.textContent ?? ''
    expect(text).toContain("This message couldn't be delivered to gone@example.com.")
    expect(text).toContain(
      'This address bounced before, so it is no longer sent to. Ask your admin if it works again.',
    )
    expect(text).not.toContain(suppressed)
    expect([...root.querySelectorAll('pre')].map((pre) => pre.textContent)).toEqual([missing])
    expect(text).not.toContain('bob@example.com')
  })
})
