import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, reactive, ref } from 'vue'

import { toast } from '@/platform/feedback'
import { openSettings, settingsTab, showSettings } from '@/platform/settings'
import { leaveToSignInAgain, pageToReturnTo } from '@/platform/settings/signInAgain'

import { useReturnToSecurity } from './useReturnToSecurity'

const page = vi.hoisted(() => ({ replace: vi.fn(async () => undefined) }))
const status = ref('authenticated')
const user = ref({ id: 'person@example.com', email: 'person@example.com' })
const route = reactive({ path: '/', hash: '', query: {}, matched: [{}] })
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: page.replace }),
}))
vi.mock('@/platform/session', () => ({ useSession: () => ({ status, user }) }))
vi.mock('@/platform/feedback', () => ({ toast: { warning: vi.fn() } }))

let app: ReturnType<typeof createApp> | undefined
beforeEach(() => {
  window.history.replaceState(null, '', '/drive?tab=1#row')
  openSettings()
  const back = new URL(pageToReturnTo(), 'https://suite.example')
  showSettings.value = false
  Object.assign(route, {
    path: back.pathname,
    hash: back.hash,
    query: Object.fromEntries(back.searchParams),
  })
})
afterEach(() => {
  app?.unmount()
  showSettings.value = false
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.clearAllMocks()
})

function load(canOpen = ref(true)) {
  app = createApp({
    setup() {
      useReturnToSecurity(canOpen)
      return () => null
    },
  })
  app.mount(document.createElement('div'))
}

it('reopens Security once the person is back, and not over a page still asking for a code', async () => {
  leaveToSignInAgain('#provider', '/drive', 'person@example.com')
  const back = route.path
  route.path = '/login'
  load()
  await nextTick()
  expect(page.replace).not.toHaveBeenCalled()

  route.path = back
  await vi.waitFor(() => expect(showSettings.value).toBe(true))
  expect(settingsTab.value).toBe('account.security')
  expect(page.replace).toHaveBeenCalledExactlyOnceWith({
    path: '/drive',
    query: { tab: '1' },
    hash: '#row',
  })
  expect(toast.warning).not.toHaveBeenCalled()
  expect(sessionStorage.length).toBe(0)
})

it('warns when someone else came back, also while their setup keeps Settings away', async () => {
  leaveToSignInAgain('#provider', '/drive', 'other@example.com')
  load(ref(false))
  await vi.waitFor(() => expect(page.replace).toHaveBeenCalled())
  await Promise.resolve()

  expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
    'You signed in as someone else. You’re now person@example.com.',
  )
  expect(showSettings.value).toBe(false)
})

it('ignores a link that asks for Security when nobody left to confirm', async () => {
  load()
  await vi.waitFor(() => expect(page.replace).toHaveBeenCalled())
  await Promise.resolve()

  expect(showSettings.value).toBe(false)
})
