import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import SignedInAccounts from './SignedInAccounts.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/components/Avatar')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
}))

interface Account {
  n: number | null
  user: string
  email: string
  full_name: string
}
const signedIn = vi.hoisted(() => {
  const data: Account[] = []
  return { data, refetch: vi.fn() }
})
vi.mock('@/api', () => ({
  api: { suite: { signedInAccounts: { list: 'list' } } },
  useQuery: () => signedIn,
}))

const switchAccount = vi.fn()
vi.mock('@/platform/session', () => ({ useSession: () => ({ switchAccount }) }))

const assign = vi.fn()
let app: ReturnType<typeof createApp> | undefined
let page: HTMLElement

function open() {
  vi.stubGlobal('location', { assign })
  page = document.createElement('div')
  document.body.append(page)
  app = createApp({ render: () => h(SignedInAccounts, { destination: '/mail' }) })
  app.use(translationPlugin).mount(page)
}

function accountButton(name: string) {
  const button = [...page.querySelectorAll('button')].find((candidate) =>
    candidate.textContent?.includes(name),
  )
  if (!button) throw new Error(`No account ${name}`)
  return button
}

afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  signedIn.data = []
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('offers each account signed in on this browser and continues as it where sign-in was headed', async () => {
  signedIn.data = [
    { n: 0, user: 'akash@frappe.email', email: 'akash@frappe.email', full_name: 'Akash' },
    { n: 2, user: 'maya@frappe.email', email: 'maya@frappe.email', full_name: 'Maya' },
  ]
  open()

  expect(page.textContent).toContain('Continue as')
  accountButton('Maya').click()

  await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/mail'))
  expect(switchAccount).toHaveBeenCalledWith(2)
})

it('says why and stays on sign-in when an account was signed out meanwhile', async () => {
  signedIn.data = [
    { n: 0, user: 'akash@frappe.email', email: 'akash@frappe.email', full_name: 'Akash' },
  ]
  switchAccount.mockRejectedValueOnce(
    new TransportError({
      type: 'ValidationError',
      status: 417,
      message: 'This account was signed out. Please sign in to it again.',
    }),
  )
  open()

  accountButton('Akash').click()

  await vi.waitFor(() =>
    expect(page.textContent).toContain('This account was signed out. Please sign in to it again.'),
  )
  expect(assign).not.toHaveBeenCalled()
  expect(signedIn.refetch).toHaveBeenCalled()
})

it('shows nothing when no other account is signed in on this browser', async () => {
  open()
  await nextTick()

  expect(page.textContent).not.toContain('Continue as')
})
