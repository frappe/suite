import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue'

import type { Mail } from '@/apps/mail/types'

const server = vi.hoisted(() => ({
  options: Object.fromEntries<unknown>([]),
  asked: new Array<{ account: string; ids: string[] }>(),
  failing: false,
}))
vi.mock('@/api', () => ({
  api: { mail: { messages: { unsubscribeOptions: 'unsubscribeOptions' } } },
  client: {
    query: async (_reference: string, input: { account: string; ids: string[] }) => {
      server.asked.push(input)
      if (server.failing) throw new Error('offline')
      return Object.fromEntries(
        Object.entries(server.options).filter(([id]) => input.ids.includes(id)),
      )
    },
  },
}))
const held: { removal: unknown; restore: () => void; onFailed: (error: unknown) => void }[] = []
vi.mock('@/apps/mail/utils', () => ({
  commitAfterUndo: vi.fn((options: (typeof held)[number]) => held.push(options)),
}))
const toastError = vi.fn()
vi.mock('frappe-ui', () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }))
vi.stubGlobal('__', (text: string) => text)

const mail = (id: string, fields: Partial<Mail> = {}) =>
  fromPartial<Mail>({ id, from_email: 'news@example.com', ...fields })
const ONE_CLICK = {
  one_click: 'https://n.example/u',
  mailto: null,
  link: 'https://n.example/u',
  unsubscribed: false,
}
const PAGE_ONLY = {
  one_click: null,
  mailto: null,
  link: 'https://n.example/p',
  unsubscribed: false,
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const account = shallowRef('acc')
const open = shallowRef<Mail[]>([])
let scope: EffectScope
const setUp = async (allowed: (mail: Mail) => boolean = () => true) => {
  const { useUnsubscribe } = await import('./useUnsubscribe')
  const unsubscribing = scope.run(() =>
    useUnsubscribe(
      () => account.value,
      () => open.value,
      allowed,
      (_mail, url) => window.open(url, '_blank', 'noopener'),
    ),
  )!
  await settle()
  return unsubscribing
}
const show = async (ids: string[]) => {
  open.value = ids.map((id) => mail(id))
  await nextTick()
  await settle()
}

describe('useUnsubscribe', () => {
  beforeEach(() => {
    scope = effectScope()
    account.value = 'acc'
    open.value = [mail('a'), mail('b'), mail('c')]
    server.options = {}
    server.asked.length = 0
    server.failing = false
    held.length = 0
    toastError.mockClear()
  })
  afterEach(() => scope.stop())

  it('asks only about the mail it may offer it on, and offers it where the header does', async () => {
    server.options = { a: ONE_CLICK }
    const { offers } = await setUp((m) => m.id !== 'c')
    expect(server.asked).toEqual([{ account: 'acc', ids: ['a', 'b'] }])
    expect([offers(mail('a')), offers(mail('b')), offers(mail('c'))]).toEqual([true, false, false])
  })

  it('reads as unsubscribed at once, holds the request for Undo, and Undo takes it back', async () => {
    server.options = { a: ONE_CLICK }
    const { isUnsubscribed, unsubscribe } = await setUp()
    unsubscribe(mail('a'))
    expect(isUnsubscribed(mail('a'))).toBe(true)
    expect(held.map((h) => h.removal)).toEqual([{ kind: 'unsubscribe', account: 'acc', id: 'a' }])

    held[0].restore()
    expect(isUnsubscribed(mail('a'))).toBe(false)
  })

  it('opens the page of a sender offering nothing else, and marks nothing', async () => {
    server.options = { a: PAGE_ONLY }
    const openPage = vi.spyOn(window, 'open').mockReturnValue(null)
    const { isUnsubscribed, unsubscribe } = await setUp()
    unsubscribe(mail('a'))
    expect(openPage).toHaveBeenCalledWith('https://n.example/p', '_blank', 'noopener')
    expect(held).toEqual([])
    expect(isUnsubscribed(mail('a'))).toBe(false)
  })

  it('offers the sender’s page when the request is refused', async () => {
    server.options = { a: ONE_CLICK }
    const { unsubscribe } = await setUp()
    unsubscribe(mail('a'))
    held[0].onFailed(new Error('refused'))
    expect(toastError).toHaveBeenCalledWith(
      'Could not unsubscribe',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Open their page' }) }),
    )
  })

  it('says unsubscribed of mail the server has marked so', async () => {
    server.options = { a: { ...ONE_CLICK, unsubscribed: true } }
    const { isUnsubscribed, unsubscribe } = await setUp()
    expect(isUnsubscribed(mail('a'))).toBe(true)
    unsubscribe(mail('a'))
    expect(held).toEqual([])
  })

  it('says unsubscribed only in the account it was done in', async () => {
    server.options = { a: ONE_CLICK }
    const { isUnsubscribed, offers, unsubscribe } = await setUp()
    unsubscribe(mail('a'))
    account.value = 'other'
    await settle()
    expect(offers(mail('a'))).toBe(true)
    expect(isUnsubscribed(mail('a'))).toBe(false)
  })

  it('asks only about the mail opened since, and keeps what it knows of the rest', async () => {
    server.options = { a: ONE_CLICK, d: ONE_CLICK }
    const { offers } = await setUp()
    server.asked.length = 0

    await show(['a', 'b', 'c', 'd'])
    expect(server.asked).toEqual([{ account: 'acc', ids: ['d'] }])
    expect([offers(mail('a')), offers(mail('d'))]).toEqual([true, true])

    await show(['a'])
    await show(['a', 'b', 'c', 'd'])
    expect(server.asked).toHaveLength(1)
  })

  it('never asks about more mail at once than the server reads', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `m${i}`)
    open.value = []
    await setUp()

    await show(ids)
    expect(server.asked.map((request) => request.ids.length)).toEqual([50, 50, 20])
    expect(server.asked.flatMap((request) => request.ids)).toEqual(ids)
  })

  it('asks again about mail it could not ask about, once more is opened', async () => {
    server.options = { a: ONE_CLICK }
    server.failing = true
    const { offers } = await setUp()
    expect(offers(mail('a'))).toBe(false)

    server.failing = false
    await show(['a', 'b', 'c', 'd'])
    expect(offers(mail('a'))).toBe(true)
  })
})
