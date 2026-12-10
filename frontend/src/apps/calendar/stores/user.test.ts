import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

import { userStore } from '@/apps/calendar/stores/user'
import type { CalendarRow } from '@/apps/calendar/utils/calendars'

const server = vi.hoisted(() => {
  const calendars: CalendarRow[] = []
  return { calendars }
})

vi.mock('@/api', async (original) => {
  const actual = await original<typeof import('@/api')>()
  return {
    ...actual,
    useQuery: (query: unknown) =>
      reactive({
        data: query === actual.api.calendar.calendars.list ? server.calendars : undefined,
        refetch: vi.fn().mockResolvedValue(undefined),
      }),
  }
})

const participant = (email: string, isDefault: 0 | 1 = 0) => ({
  name: `acc|${email}`,
  id: email,
  _name: email.split('@')[0],
  email,
  default: isDefault,
  account: 'acc',
})
const identity = (email: string) => ({ name: `acc|${email}`, id: email, email })

const storeWith = (participants?: object[], identities?: object[]) => {
  const store = userStore()
  store.participantIdentities.data = participants
  store.identities.data = identities
  return store
}

describe('organizerIdentity', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('is undefined until both lists load', () => {
    expect(storeWith(undefined, undefined).organizerIdentity).toBeUndefined()
    expect(storeWith([participant('a@x.io')], undefined).organizerIdentity).toBeUndefined()
    expect(storeWith(undefined, [identity('a@x.io')]).organizerIdentity).toBeUndefined()
  })

  it('is undefined when no address is both a mail and a participant identity', () => {
    expect(storeWith([], []).organizerIdentity).toBeUndefined()
    expect(
      storeWith([participant('a@x.io')], [identity('b@x.io')]).organizerIdentity,
    ).toBeUndefined()
  })

  it('prefers the participant identity flagged default when it can send', () => {
    const store = storeWith(
      [participant('a@x.io'), participant('b@x.io', 1)],
      [identity('a@x.io'), identity('b@x.io')],
    )
    expect(store.organizerIdentity?.email).toBe('b@x.io')
  })

  it('skips a default that has no mail identity', () => {
    const store = storeWith([participant('a@x.io'), participant('b@x.io', 1)], [identity('a@x.io')])
    expect(store.organizerIdentity?.email).toBe('a@x.io')
  })

  it('falls back to the first common identity when none is flagged', () => {
    const store = storeWith(
      [participant('c@x.io'), participant('a@x.io'), participant('b@x.io')],
      [identity('b@x.io'), identity('a@x.io')],
    )
    expect(store.organizerIdentity?.email).toBe('a@x.io')
  })
})

describe('which calendars are drawn', () => {
  const row = (name: string, extra: Partial<CalendarRow> = {}): CalendarRow => ({
    name: `acc|${name}`,
    account: 'acc',
    id: name,
    _name: name,
    default: 0,
    visible: 1,
    may_write_all: 0,
    may_delete: 0,
    ...extra,
  })
  const mine = row('mine', { may_write_all: 1, may_delete: 1 })
  const team = row('team')
  const holidays = row('h1', { name: 'external|h1', account: 'external' })
  const leave = row('leave', { name: 'frappe|leave', account: 'frappe' })

  const drawn = () =>
    Object.fromEntries((userStore().calendars.data ?? []).map((cal) => [cal.name, cal.visible]))

  beforeEach(() => {
    localStorage.clear()
    server.calendars.splice(0, Infinity, mine, team, holidays, leave)
    setActivePinia(createPinia())
  })

  it("starts shared calendars unticked, the site's own among them, the reader's own as the server says, and their Frappe holidays and leave ticked", () => {
    expect(drawn()).toEqual({
      'acc|mine': 1,
      'acc|team': 0,
      'external|h1': 0,
      'frappe|leave': 1,
    })
  })

  it('draws a shared calendar once the reader ticks it, and hides Frappe leave once unticked', () => {
    userStore().sharedVisibility = { 'external|h1': 1, 'frappe|leave': 0 }
    expect(drawn()).toEqual({
      'acc|mine': 1,
      'acc|team': 0,
      'external|h1': 1,
      'frappe|leave': 0,
    })
  })

  it('carries forward legacy shared calendar visibility and preserves choices already saved', async () => {
    server.calendars.push(row('archive'), row('birthdays'))
    localStorage.setItem('calendar-hidden-shared', JSON.stringify(['acc|archive']))
    localStorage.setItem('calendar-shared-visibility', JSON.stringify({ 'acc|birthdays': 0 }))

    expect(drawn()).toEqual({
      'acc|mine': 1,
      'acc|team': 1,
      'external|h1': 0,
      'frappe|leave': 1,
      'acc|archive': 0,
      'acc|birthdays': 0,
    })
    await nextTick()
    expect(JSON.parse(localStorage.getItem('calendar-shared-visibility') ?? 'null')).toEqual({
      'acc|team': 1,
      'acc|archive': 0,
      'acc|birthdays': 0,
    })
  })
})
