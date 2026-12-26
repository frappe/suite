import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import ReauthDialog from './ReauthDialog.vue'

const server = vi.hoisted(() => ({
  beginReauthWebAuthn: vi.fn(async () => ({ challenge_id: 'challenge', options: {} })),
  reauthVerify: vi.fn(async () => ({ ok: true })),
}))
interface Security {
  has_password: boolean
  sign_in_providers: { name: string; provider_name: string }[]
}
interface Status {
  data: Security
}
const status = vi.hoisted((): Status => ({
  data: { has_password: true, sign_in_providers: [] },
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
      security: {
        beginReauthWebAuthn: 'beginReauthWebAuthn',
        reauthVerify: 'reauthVerify',
        getStatus: 'getStatus',
        loginConfig: 'loginConfig',
      },
    },
  },
  client: {
    query: async (_method: string, input: { redirect_to: string }) => ({
      social_providers: [
        { name: 'google', auth_url: 'https://google.example' },
        { name: 'frappe', auth_url: `https://frappe.example?back=${input.redirect_to}` },
      ],
    }),
  },
  useQuery: () => status,
  useMutation: (method: keyof typeof server) => ({ run: server[method] }),
}))
const left = vi.hoisted(() => vi.fn())
vi.mock('@/platform/settings/signInAgain', () => ({
  leaveToSignInAgain: left,
  pageToReturnTo: () => '/home?open-security=1',
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ user: { value: { id: 'person@example.com' } } }),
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
  status.data = { has_password: true, sign_in_providers: [] }
})

async function open(hasPasskey: boolean, enrolled = true, keepsPage = false) {
  const verified = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const isOpen = ref(false)
  app = createApp({
    render: () =>
      h(ReauthDialog, {
        open: isOpen.value,
        enrolled,
        keepsPage,
        hasPasskey,
        onVerified: verified,
      }),
  }).use(translationPlugin)
  app.mount(root)
  isOpen.value = true
  await vi.waitFor(() => expect(document.body.textContent).toContain('Confirm it’s you'))
  return verified
}

function button(label: string) {
  return Array.from(document.querySelectorAll('button')).find((one) =>
    one.textContent?.includes(label),
  )
}

it('confirms with the password and a recovery code', async () => {
  const verified = await open(false)
  expect(button('Continue with passkey')).toBeUndefined()
  expect(button('Use an authenticator code')).toBeUndefined()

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
  button('Continue with passkey')!.click()

  await vi.waitFor(() => expect(verified).toHaveBeenCalled())
  expect(server.reauthVerify).toHaveBeenCalledExactlyOnceWith({
    method: 'webauthn',
    challenge_id: 'challenge',
    credential: { id: 'touched' },
  })
})

it.each([false, true])(
  'offers another sign-in instead of a password to someone who has none (keeps page: %s)',
  async (keepsPage) => {
    status.data = {
      has_password: false,
      sign_in_providers: [{ name: 'frappe', provider_name: 'Frappe' }],
    }
    await open(false, false, keepsPage)

    expect(document.querySelector('input')).toBeNull()
    expect(button('Confirm')).toBeUndefined()
    button('Sign in again with Frappe')!.click()
    await vi.waitFor(() =>
      expect(left).toHaveBeenCalledExactlyOnceWith(
        'https://frappe.example?back=/home?open-security=1',
        '/home?open-security=1',
        'person@example.com',
      ),
    )
  },
)

it('shows the passkey alone and keeps the other ways one step away', async () => {
  status.data = {
    has_password: true,
    sign_in_providers: [{ name: 'frappe', provider_name: 'Frappe' }],
  }
  await open(true)
  expect(button('Continue with passkey')).toBeDefined()
  expect(button('Sign in again with Frappe')).toBeUndefined()
  expect(document.querySelector('input')).toBeNull()

  button('Try another way')!.click()
  await nextTick()
  expect(button('Sign in again with Frappe')).toBeDefined()
  button('Password and code')!.click()
  await nextTick()
  expect(document.querySelector('input[type="password"]')).not.toBeNull()
  expect(button('Continue with passkey')).toBeUndefined()

  button('Try another way')!.click()
  await nextTick()
  button('Passkey')!.click()
  await nextTick()
  expect(button('Continue with passkey')).toBeDefined()
})

it('offers no other way to someone who has only one', async () => {
  await open(false)
  expect(document.querySelector('input[type="password"]')).not.toBeNull()
  expect(button('Try another way')).toBeUndefined()
})
