import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, reactive, ref } from 'vue'

import { toast } from '@/platform/feedback'
import type { Session } from '@/platform/session'
import { useTwoFactorReminder } from '@/shell/twoFactorReminder'

vi.mock('@/platform/feedback', () => ({ toast: { warning: vi.fn() } }))
vi.mock('@/platform/session', () => ({
  useSession: () =>
    fromPartial<Session>({
      status: ref('authenticated'),
      user: ref({ id: 'maya@northwind.test' }),
    }),
}))
const account = reactive<{ data: { security_enrollment_deadline: string | null } }>({
  data: { security_enrollment_deadline: null },
})
vi.mock('@/api', () => ({ api: { suite: { account: {} } }, useQuery: () => account }))

let app: ReturnType<typeof createApp> | undefined
function openTab(shown = true) {
  app?.unmount()
  app = createApp({
    setup() {
      useTwoFactorReminder(() => shown)
      return () => null
    },
  })
  app.mount(document.createElement('div'))
}

async function pass(hours: number) {
  await vi.advanceTimersByTimeAsync(hours * 60 * 60 * 1000)
  await nextTick()
}

const reminders = () => vi.mocked(toast.warning).mock.calls.length

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-05T09:00:00') })
  account.data.security_enrollment_deadline = '2027-01-10T09:00:00'
})
afterEach(() => {
  app?.unmount()
  app = undefined
  localStorage.clear()
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('reminds once a day in the last three days, even in a tab left open, and stops at the deadline', async () => {
  openTab()
  await pass(47)
  expect(reminders()).toBe(0)

  await pass(2)
  expect(reminders()).toBe(1)
  expect(vi.mocked(toast.warning).mock.calls[0]![0]).toMatch(/by Jan 10$/)

  openTab()
  await pass(1)
  expect(reminders()).toBe(1)

  await pass(24)
  expect(reminders()).toBe(2)

  await pass(24 * 7)
  expect(reminders()).toBe(4)
})

it('stops once the person has set up 2FA', async () => {
  openTab()
  await pass(49)
  account.data.security_enrollment_deadline = null
  await pass(24)
  expect(reminders()).toBe(1)
})

it('waits while a page without the shell, such as a call, is open', async () => {
  openTab(false)
  await pass(72)
  expect(reminders()).toBe(0)

  openTab()
  await pass(1)
  expect(reminders()).toBe(1)
})
