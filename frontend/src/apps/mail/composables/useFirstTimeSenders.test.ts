import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'

import { useFirstTimeSenders } from '@/apps/mail/composables/useFirstTimeSenders'
import type { Mail, ScreenedAddress } from '@/apps/mail/types'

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
const setUp = (thread: Mail[], screened: ScreenedAddress[] = []) =>
  scope.run(() =>
    useFirstTimeSenders(
      () => 'acc',
      () => thread,
      () => screened,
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

  await openLink(stranger, 'https://elsewhere.example/', { unsubscribing: true })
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

it('still asks on the links of an address you accepted', async () => {
  const accepted = mail('a', 'ann@fox.example')
  const { openLink } = setUp(
    [accepted],
    fromPartial<ScreenedAddress[]>([{ email: 'Ann@fox.example', action: 'Accepted' }]),
  )
  answer.data = ['a']
  await nextTick()

  confirm.mockResolvedValue(false)
  await openLink(accepted, 'https://fox.example/')
  expect(confirm).toHaveBeenCalledOnce()
  expect(open).not.toHaveBeenCalled()
})

it('does not ask about a domain you trust, but does for its subdomains', async () => {
  const colleague = mail('a', 'Ann@Fox.example')
  const subdomain = mail('b', 'ann@mail.fox.example')
  const { isFirstTime, openLink } = setUp(
    [colleague, subdomain],
    fromPartial<ScreenedAddress[]>([
      { email: '@fox.example', action: 'Accepted' },
      { email: '@mail.fox.example', action: 'Spam' },
    ]),
  )
  answer.data = ['a', 'b']
  await nextTick()
  expect([colleague, subdomain].filter(isFirstTime)).toEqual([subdomain])

  confirm.mockResolvedValue(false)
  await openLink(colleague, 'https://fox.example/')
  await openLink(subdomain, 'https://mail.fox.example/')
  expect(open).toHaveBeenCalledOnce()
  expect(confirm).toHaveBeenCalledOnce()
})
