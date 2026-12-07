import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

const loading: string[] = []
const successes: string[] = []
vi.mock('frappe-ui', async (original) => ({
  ...(await original<typeof import('frappe-ui')>()),
  toast: {
    dismiss: vi.fn(),
    success: vi.fn((message: string) => successes.push(message)),
    error: vi.fn(),
    loading: vi.fn((message: string) => {
      loading.push(message)
      return 1
    }),
  },
}))

const answers: { state: string; done: number; total: number; left_inbox: boolean }[] = []
vi.mock('@/api', async () => {
  const { api } = await import('@/apps/mail/client/generated')
  return {
    api: { mail: api },
    client: {
      query: vi.fn(() => Promise.resolve(answers.shift())),
      mutation: vi.fn(() => Promise.resolve([])),
    },
  }
})

const { resumeRunningActs } = await import('./conversationActs')
const { isLeavingList } = await import('./runningActs')

describe('a reload while an action on a long conversation runs', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.setItem(
      'suite.mail.runningActs',
      JSON.stringify([
        {
          token: 't1',
          phase: 'running',
          total: 5367,
          account: 'uk',
          leaves: 'inbox',
          thread_ids: ['ohb'],
        },
      ]),
    )
  })

  it('keeps the row off the list and the toast up until the action ends', async () => {
    answers.push(
      { state: 'running', done: 2000, total: 5367, left_inbox: false },
      { state: 'done', done: 5367, total: 5367, left_inbox: true },
    )
    resumeRunningActs()
    expect(isLeavingList('uk', 'inbox', 'ohb')).toBe(true)

    await vi.advanceTimersByTimeAsync(1000)
    await nextTick()
    expect(loading.at(-1)).toBe('Updating 2,000 of 5,367 messages…')

    await vi.advanceTimersByTimeAsync(1000)
    await vi.runAllTimersAsync()
    expect(successes).toEqual(['5,367 messages updated'])
    expect(isLeavingList('uk', 'inbox', 'ohb')).toBe(false)
    expect(sessionStorage.getItem('suite.mail.runningActs')).toBeNull()
  })
})
