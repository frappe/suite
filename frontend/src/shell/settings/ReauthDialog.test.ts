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

async function open(hasPasskey: boolean) {
  const verified = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const isOpen = ref(false)
  app = createApp({
    render: () =>
      h(ReauthDialog, {
        open: isOpen.value,
        enrolled: true,
        hasPasskey,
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

it('confirms with the password and a recovery code', async () => {
  const verified = await open(false)
  expect(button('Verify with passkey')).toBeUndefined()
  expect(button('Use an authenticator code instead')).toBeUndefined()

  const [password, code] = document.querySelectorAll('input')
  for (const [input, value] of [
    [password, 'one-secret'],
    [code, 'ABCD-EFGH'],
  ] as const) {
    input!.value = value
    input!.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await nextTick()
  button('Confirm')!.click()

  await vi.waitFor(() => expect(verified).toHaveBeenCalled())
  expect(server.reauthVerify).toHaveBeenCalledExactlyOnceWith({
    method: 'password',
    password: 'one-secret',
    recovery_code: 'ABCD-EFGH',
  })
})

it('confirms with a passkey alone for someone who has one', async () => {
  const verified = await open(true)
  button('Verify with passkey')!.click()

  await vi.waitFor(() => expect(verified).toHaveBeenCalled())
  expect(server.reauthVerify).toHaveBeenCalledExactlyOnceWith({
    method: 'webauthn',
    challenge_id: 'challenge',
    credential: { id: 'touched' },
  })
})
