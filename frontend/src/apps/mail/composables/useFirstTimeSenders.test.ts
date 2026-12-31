import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, type EffectScope } from 'vue'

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
const setUp = (
  thread: Mail[],
  isShown: (mail: Mail) => boolean = () => true,
  screened: ScreenedAddress[] = [],
) =>
  scope.run(() =>
    useFirstTimeSenders(
      () => 'acc',
      () => thread,
      isShown,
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

it('warns once a sender, on the first of their messages that is open, and never on a bounce', async () => {
  const collapsed = reactive(new Set(['acc|a']))
  const thread = [
    mail('a', 'lena@fox.example'),
    mail('b', 'Lena@fox.example'),
    mail('c', 'lena@fox.example'),
    mail('d', 'known@fox.example'),
    mail('e', 'mailer-daemon@fox.example', { dsn_blob_id: 'blob' }),
  ]
  const { warned } = setUp(thread, ({ name }) => !collapsed.has(name))
  expect([...warned.value]).toEqual([])

  answer.data = ['a', 'b', 'c', 'e']
  await nextTick()
  expect([...warned.value]).toEqual(['acc|b'])
  collapsed.clear()
  expect([...warned.value]).toEqual(['acc|a'])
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

  await openLink(stranger, 'https://elsewhere.example/')
  expect(confirm).toHaveBeenCalledTimes(3)
})

it('opens a link of a sender you know without asking', async () => {
  const known = mail('k', 'omar@known.example')
  const { openLink } = setUp([known])
  answer.data = []
  await openLink(known, 'https://known.example/two')
  expect(open).toHaveBeenCalledOnce()
  expect(confirm).not.toHaveBeenCalled()
})

it('stops warning about an address you said yes to, but still asks on its links', async () => {
  const thread = [mail('a', 'ann@fox.example'), mail('b', 'ben@fox.example')]
  const { warned, vet, openLink } = setUp(
    thread,
    undefined,
    fromPartial<ScreenedAddress[]>([{ email: 'Ann@fox.example', action: 'Accepted' }]),
  )
  answer.data = ['a', 'b']
  await nextTick()
  expect([...warned.value]).toEqual(['acc|b'])

  vet('Ben@fox.example')
  expect([...warned.value]).toEqual([])

  confirm.mockResolvedValue(false)
  await openLink(thread[0], 'https://fox.example/')
  await openLink(thread[1], 'https://fox.example/')
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(open).not.toHaveBeenCalled()
})

it('neither warns nor asks about a domain you trust, but does for its subdomains', async () => {
  const colleague = mail('a', 'Ann@Fox.example')
  const subdomain = mail('b', 'ann@mail.fox.example')
  const { warned, openLink } = setUp(
    [colleague, subdomain],
    undefined,
    fromPartial<ScreenedAddress[]>([
      { email: '@fox.example', action: 'Accepted' },
      { email: '@mail.fox.example', action: 'Spam' },
    ]),
  )
  answer.data = ['a', 'b']
  await nextTick()
  expect([...warned.value]).toEqual(['acc|b'])

  confirm.mockResolvedValue(false)
  await openLink(colleague, 'https://fox.example/')
  await openLink(subdomain, 'https://mail.fox.example/')
  expect(open).toHaveBeenCalledOnce()
  expect(confirm).toHaveBeenCalledOnce()
})
