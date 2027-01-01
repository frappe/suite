import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'

import { useFirstTimeSenders } from '@/apps/mail/composables/useFirstTimeSenders'
import type { Mail } from '@/apps/mail/types'

const answer = await vi.hoisted(async () => {
  const { reactive: observed } = await import('vue')
  return observed<{ data?: string[] }>({})
})
vi.mock('@/api', () => ({
  api: { mail: { messages: { fromFirstTimeSenders: 'fromFirstTimeSenders' } } },
  useQuery: () => answer,
}))
const confirm = vi.hoisted(() => vi.fn<(options: { title: string }) => Promise<boolean>>())
vi.mock('@/platform/feedback', () => ({ confirm }))

const mail = (id: string, from: string, fields: Partial<Mail> = {}) =>
  fromPartial<Mail>({ id, name: `acc|${id}`, from_email: from, ...fields })
const open = vi.fn()
let scope: EffectScope
const setUp = (
  thread: Mail[],
  {
    waiting = true,
    accepted = false,
    told,
  }: { waiting?: boolean; accepted?: boolean; told?: string[] } = {},
) =>
  scope.run(() =>
    useFirstTimeSenders(
      () => 'acc',
      () => thread,
      () => told,
      () => waiting,
      () => accepted,
    ),
  )!

beforeEach(() => {
  scope = effectScope()
  answer.data = undefined
  open.mockReset()
  confirm.mockReset()
  vi.stubGlobal('open', open)
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

it('opens a link of a first-time sender only once they say so, and asks once a site', async () => {
  const stranger = mail('a', 'corridor@mail.example')
  const { openLink } = setUp([stranger])
  answer.data = ['a']
  await nextTick()

  confirm.mockResolvedValue(false)
  await openLink(stranger, 'https://user@corridor.example/join')
  expect(confirm.mock.calls[0][0].title).toContain('Open corridor.example?')
  expect(open).not.toHaveBeenCalled()

  confirm.mockResolvedValue(true)
  await openLink(stranger, 'https://corridor.example/join')
  await openLink(stranger, 'https://corridor.example/other')
  expect(open.mock.calls.map(([url]) => url)).toEqual([
    'https://corridor.example/join',
    'https://corridor.example/other',
  ])
  expect(confirm).toHaveBeenCalledTimes(2)

  await openLink(stranger, 'https://elsewhere.example/', { orBlock: () => {} })
  expect(confirm).toHaveBeenCalledTimes(3)
  expect(confirm.mock.calls[2][0].title).toContain('Unsubscribe on elsewhere.example?')
})

it('opens a link of a sender you know, or in a bounce, without asking', async () => {
  const known = mail('k', 'omar@known.example')
  const bounce = mail('e', 'mailer-daemon@fox.example', { dsn_blob_id: 'blob' })
  const { openLink } = setUp([known, bounce])
  answer.data = ['e']
  await nextTick()
  await openLink(known, 'https://known.example/two')
  await openLink(bounce, 'https://fox.example/help')
  expect(open).toHaveBeenCalledTimes(2)
  expect(confirm).not.toHaveBeenCalled()
})

it('asks before links only while the question about the sender waits, and before unsubscribing until you accept them', async () => {
  const stranger = mail('a', 'ann@fox.example')
  const block = { orBlock: () => {} }
  confirm.mockResolvedValue(false)

  const unasked = setUp([stranger], { waiting: false })
  answer.data = ['a']
  await nextTick()
  await unasked.openLink(stranger, 'https://fox.example/')
  expect(open).toHaveBeenCalledOnce()
  expect(confirm).not.toHaveBeenCalled()
  await unasked.openLink(stranger, 'https://fox.example/leave', block)
  expect(open).toHaveBeenCalledOnce()
  expect(confirm).toHaveBeenCalledOnce()

  const accepted = setUp([stranger], { waiting: false, accepted: true })
  await nextTick()
  await accepted.openLink(stranger, 'https://fox.example/leave', block)
  expect(open).toHaveBeenCalledTimes(2)
  expect(confirm).toHaveBeenCalledOnce()
})

it('knows a first-time sender from the opened conversation, before the separate answer is in', () => {
  const stranger = mail('a', 'ann@fox.example')
  const known = mail('b', 'omar@known.example')
  const { isFirstTime } = setUp([stranger, known], { told: ['a'] })
  expect([stranger, known].filter(isFirstTime)).toEqual([stranger])
})
