import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { translationPlugin } from '@/platform/translation'

import LoginView from './LoginView.vue'

const server = vi.hoisted(() => ({ loginPassword: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/components/Alert')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/FormControl')),
}))
vi.mock('@/api', () => ({
  api: { suite: { security: { loginPassword: 'loginPassword' } } },
  useQuery: () => ({ data: { password_login_enabled: true, social_providers: [] } }),
  useMutation: (method: string) => ({
    isPending: false,
    run: method === 'loginPassword' ? server.loginPassword : vi.fn(),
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
beforeEach(() => {
  page = document.createElement('div')
  document.body.append(page)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:path(.*)', component: LoginView }],
  })
  app = createApp(LoginView).use(router).use(translationPlugin)
  app.mount(page)
})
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
