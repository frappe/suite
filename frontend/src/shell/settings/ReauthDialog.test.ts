import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import ReauthDialog from './ReauthDialog.vue'

const server = vi.hoisted(() => ({
  beginReauthWebAuthn: vi.fn(async () => ({ challenge_id: 'challenge', options: {} })),
  reauthVerify: vi.fn(async () => ({ ok: true })),
}))
vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Dialog')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/FormControl')),
}))
vi.mock('@/api', () => ({
  api: {
    suite: {
      security: { beginReauthWebAuthn: 'beginReauthWebAuthn', reauthVerify: 'reauthVerify' },
    },
  },
  useMutation: (method: keyof typeof server) => ({ run: server[method] }),
}))
vi.mock('@/platform/webauthn', () => ({
  isWebAuthnSupported: () => true,
  isWebAuthnCancelled: () => false,
  getWebAuthnAssertion: async () => ({ id: 'touched' }),
}))

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

async function open(credentials: { user_verified: boolean }[]) {
  const verified = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const isOpen = ref(false)
  app = createApp({
    render: () =>
      h(ReauthDialog, {
        open: isOpen.value,
        enrolled: true,
        credentials,
        passkeyOriginSupported: true,
        onVerified: verified,
      }),
  }).use(translationPlugin)
  app.mount(root)
  isOpen.value = true
  await vi.waitFor(() => expect(document.querySelector('input[type="password"]')).not.toBeNull())
  return verified
}

function button(label: string) {
  return Array.from(document.querySelectorAll('button')).find((one) =>
    one.textContent?.includes(label),
  )
}

it('confirms with the password and a key that only takes a touch', async () => {
  const verified = await open([{ user_verified: false }])
  expect(button('Verify with passkey')).toBeUndefined()

  const password = document.querySelector<HTMLInputElement>('input[type="password"]')!
  password.value = 'one-secret'
  password.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  button('Confirm')!.click()

  await vi.waitFor(() => expect(verified).toHaveBeenCalled())
  expect(server.beginReauthWebAuthn).toHaveBeenCalledExactlyOnceWith({ after_password: true })
  expect(server.reauthVerify).toHaveBeenCalledExactlyOnceWith({
    method: 'password',
    password: 'one-secret',
    challenge_id: 'challenge',
    credential: { id: 'touched' },
  })
})

it('offers a passkey alone to someone who has one', async () => {
  await open([{ user_verified: true }])
  expect(button('Verify with passkey')).toBeDefined()
  expect(button('Use a security key instead')).toBeUndefined()
})
