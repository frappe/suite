import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { translationPlugin } from '@/platform/translation'

import LoginView from './LoginView.vue'

const server = vi.hoisted(() => ({
  loginPassword: vi.fn(),
  sendLoginLink: vi.fn(),
  verifyMfaCode: vi.fn(),
}))
vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/components/Alert')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/FormControl')),
}))
vi.mock('@/api', () => ({
  api: {
    suite: {
      security: {
        loginPassword: 'loginPassword',
        sendLoginLink: 'sendLoginLink',
        verifyMfaCode: 'verifyMfaCode',
      },
    },
  },
  useQuery: () => ({
    data: { password_login_enabled: true, email_link_enabled: true, social_providers: [] },
  }),
  useMutation: (method: string) => ({
    isPending: false,
    run: Object.entries(server).find(([name]) => name === method)?.[1] ?? vi.fn(),
  }),
}))

const signedIn = {
  status: 'authenticated',
  redirect_to: '/drive',
  challenge_id: null,
  methods: [],
  recovery_codes_remaining: null,
  enrollment_required: false,
  grace_deadline: null,
}

let app: ReturnType<typeof createApp> | undefined
let page: HTMLElement
function open() {
  page = document.createElement('div')
  document.body.append(page)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:path(.*)', component: LoginView }],
  })
  app = createApp(LoginView).use(router).use(translationPlugin)
  app.mount(page)
}
beforeEach(open)
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

async function signIn(user: string) {
  for (const [name, value] of [
    ['username', user],
    ['password', 'one-secret'],
  ]) {
    const input = page.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await nextTick()
  const submit = page.querySelector<HTMLButtonElement>('form button[type="submit"]')!
  submit.click()
  await vi.waitFor(() => expect(server.loginPassword).toHaveBeenCalled())
  await nextTick()
  await nextTick()
}

it('lets Administrator sign in, whose name is not an email address', async () => {
  server.loginPassword.mockResolvedValue({ ...signedIn, status: 'password_expired' })
  await signIn('Administrator')
  expect(server.loginPassword).toHaveBeenCalledWith(
    expect.objectContaining({ usr: 'Administrator', pwd: 'one-secret' }),
  )
})

it('says a reset link was sent when the password has expired', async () => {
  server.loginPassword.mockResolvedValue({ ...signedIn, status: 'password_expired' })
  await signIn('maya@example.com')
  expect(page.textContent).toContain('Your password has expired')
  expect(page.querySelector('input')).toBeNull()
})

it('shows the enrollment deadline before going on', async () => {
  server.loginPassword.mockResolvedValue({
    ...signedIn,
    grace_deadline: '2027-01-15T10:00:00',
  })
  await signIn('maya@example.com')
  expect(page.textContent).toContain('requires two-factor authentication by Jan 15, 2027')
  expect(page.textContent).toContain('Continue')
})

function click(label: string) {
  Array.from(page.querySelectorAll('button'))
    .find((one) => one.textContent?.includes(label))!
    .click()
}

it('asks for the code on the verify page and swaps it for a recovery code', async () => {
  server.loginPassword.mockResolvedValue({
    ...signedIn,
    status: 'mfa_required',
    challenge_id: 'pending',
    methods: ['totp', 'recovery_code'],
  })
  server.verifyMfaCode.mockResolvedValue({ ...signedIn, recovery_codes_remaining: 9 })
  await signIn('maya@example.com')
  expect(page.querySelector('input[autocomplete="one-time-code"]')).not.toBeNull()

  click('Use a recovery code')
  await nextTick()
  const recovery = page.querySelector<HTMLInputElement>('input')!
  recovery.value = 'abcd-efgh'
  recovery.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  click('Verify')
  await vi.waitFor(() =>
    expect(server.verifyMfaCode).toHaveBeenCalledWith({
      challenge_id: 'pending',
      code: 'abcd-efgh',
      method: 'recovery',
    }),
  )
})

it('asks for no code from someone whose only method this browser cannot use', async () => {
  server.loginPassword.mockResolvedValue({
    ...signedIn,
    status: 'mfa_required',
    challenge_id: 'pending',
    methods: ['passkey'],
  })
  await signIn('maya@example.com')

  await vi.waitFor(() => expect(page.textContent).toContain('This browser can’t use your passkey'))
  expect(page.querySelector('input')).toBeNull()
})

async function askForLink() {
  click('Email me a sign-in link')
  await nextTick()
  const email = page.querySelector<HTMLInputElement>('input')!
  email.value = 'maya@example.com'
  email.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  click('Email me a link')
  await vi.waitFor(() => expect(page.textContent).toContain('Check your email'))
}

it('emails a sign-in link where the site offers one', async () => {
  await askForLink()
  expect(server.sendLoginLink).toHaveBeenCalledWith({
    email: 'maya@example.com',
    redirect_to: '/home',
  })
})

it('forgets where a social sign-in was going once it is given up', async () => {
  app?.unmount()
  document.body.innerHTML = ''
  sessionStorage.setItem('suite-login-destination', '/writer/for-someone-else')
  window.location.hash = '#verify=pending&from=social_login&methods=totp'
  open()
  await nextTick()
  click('Back to sign in')
  await nextTick()

  await askForLink()
  expect(server.sendLoginLink).toHaveBeenCalledWith({
    email: 'maya@example.com',
    redirect_to: '/home',
  })
})
