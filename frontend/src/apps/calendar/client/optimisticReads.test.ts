import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

import { createApiClient } from '@/platform/server-state'
import { createTransport, type Operation } from '@/platform/transport'

import { api } from './api'
import { registration } from './policy'

type Row = Record<string, unknown>

const updateOf = (id: string) => {
  const policy = registration.policy(fromPartial<Operation>({ id, kind: 'mutation' }))
  if (!policy.effects || policy.effects === 'none' || !policy.effects.optimisticReads)
    throw new Error(`Expected optimistic reads for ${id}`)
  // SAFETY: every Calendar event update hands back an event list in the shape it was given.
  return policy.effects.optimisticReads.update as (
    input: unknown,
    query: unknown,
    data: unknown,
  ) => Row[] | undefined
}

const week = {
  account: 'a',
  from_date: '2026-12-13T23:00:00Z',
  to_date: '2026-12-20T23:00:00Z',
  time_zone: 'Europe/Berlin',
}
const today = { ...week, from_date: '2026-12-16T23:00:00Z', to_date: '2026-12-17T22:59:59Z' }

const standup = {
  account: 'a',
  id: 'h1x-standup',
  master_id: 'standup',
  master_start: '2026-12-17T10:00:00',
  master_duration: 'PT30M',
  recurrence_id: null,
  start: '2026-12-17T10:00:00',
  duration: 'PT30M',
  time_zone: 'Europe/Berlin',
}
const moveStandup = (start: string) => ({
  account: 'a',
  id: 'standup',
  start,
  duration: 'PT30M',
  time_zone: 'Europe/Berlin',
})
const review = (day: string) => ({
  account: 'a',
  id: `review-${day}`,
  master_id: 'review',
  recurrence_id: `2026-12-${day}T15:00:00`,
  start: `2026-12-${day}T15:00:00`,
  duration: 'PT1H',
  time_zone: 'Europe/Berlin',
})

describe('optimistic Calendar event reads', () => {
  it('moves a one-off event and the start its next drag is measured from, and leaves a series to the refetch', () => {
    const update = updateOf('update_calendar_event')
    const moved = update(moveStandup('2026-12-18T09:00:00'), week, [standup, review('16')])
    expect(moved).toEqual([
      { ...standup, start: '2026-12-18T09:00:00', master_start: '2026-12-18T09:00:00' },
      review('16'),
    ])

    const series = update({ account: 'a', id: 'review', start: '2026-12-16T16:00:00' }, week, [
      review('16'),
      review('17'),
    ])
    expect(series).toBeUndefined()
  })

  it("takes a moved event off today's list", () => {
    const moved = updateOf('update_calendar_event')(moveStandup('2026-12-18T09:00:00'), today, [
      standup,
    ])
    expect(moved).toEqual([])
  })

  it('moves only the occurrence that was dragged', () => {
    const moved = updateOf('update_calendar_event_instance')(
      {
        account: 'a',
        master_id: 'review',
        recurrence_id: '2026-12-16T15:00:00',
        patch: { start: '2026-12-16T17:00:00', duration: 'PT30M' },
      },
      week,
      [review('16'), review('17')],
    )
    expect(moved).toEqual([
      { ...review('16'), start: '2026-12-16T17:00:00', duration: 'PT30M' },
      review('17'),
    ])
  })

  it('leaves to the refetch an update whose stored result the browser cannot tell', () => {
    const update = updateOf('update_calendar_event')
    const nowRepeats = {
      ...moveStandup('2026-12-18T09:00:00'),
      recurrence_rule: { frequency: 'daily' },
    }
    const nowAllDay = { ...moveStandup('2026-12-18T00:00:00'), show_without_time: true }
    expect(update(nowRepeats, week, [standup])).toBeUndefined()
    expect(update(nowAllDay, week, [standup])).toBeUndefined()

    const retitled = updateOf('update_calendar_event_instance')(
      {
        account: 'a',
        master_id: 'review',
        recurrence_id: '2026-12-16T15:00:00',
        patch: { title: 'Retro' },
      },
      week,
      [review('16')],
    )
    expect(retitled).toBeUndefined()
  })

  it('removes a deleted series with all its occurrences, and a deleted occurrence alone', () => {
    const rows = [standup, review('16'), review('17')]
    expect(
      updateOf('delete_calendar_events')({ account: 'a', ids: ['review'] }, week, rows),
    ).toEqual([standup])
    expect(
      updateOf('delete_calendar_event_instance')(
        { account: 'a', master_id: 'review', recurrence_id: '2026-12-17T15:00:00' },
        week,
        rows,
      ),
    ).toEqual([standup, review('16')])
  })
})

describe('optimistic Calendar calendar reads', () => {
  const calendar = (id: string, extra: Row = {}) => ({
    name: `a|${id}`,
    account: 'a',
    id,
    _name: id,
    color: '#2563eb',
    visible: 1,
    default: 0,
    ...extra,
  })
  const edit = updateOf('edit_calendar')

  it('hides, renames and recolours the edited calendar as the server will read it back', () => {
    const edited = edit(
      { account: 'a', id: 'work', name: ' Team ', color: '', visible: false },
      { account: 'a' },
      [calendar('work'), calendar('home')],
    )
    expect(edited).toEqual([
      calendar('work', { _name: 'Team', color: null, visible: 0 }),
      calendar('home'),
    ])
  })

  it('moves the default to the edited calendar, within its own account only', () => {
    const shared = { ...calendar('team', { default: 1 }), account: 'b', name: 'b|team' }
    const edited = edit({ account: 'a', id: 'work', default: true }, { account: 'a' }, [
      calendar('work'),
      calendar('home', { default: 1 }),
      shared,
    ])
    expect(edited).toEqual([calendar('work', { default: 1 }), calendar('home'), shared])
  })
})

const scopes: ReturnType<typeof effectScope>[] = []
const clients: ReturnType<typeof createApiClient>[] = []
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  clients.splice(0).forEach((client) => client.dispose())
})

const stored = (start: string) => ({
  name: 'a|h1x-standup',
  account: 'a',
  id: 'h1x-standup',
  master_id: 'standup',
  uid: 'u-standup',
  title: 'Standup',
  start,
  duration: 'PT30M',
  time_zone: 'Europe/Berlin',
  status: 'confirmed',
  description: '',
  show_without_time: 0,
  recurrence_id: null,
  recurrence_rule: null,
  organizer: 'maya@northwind.test',
  calendars: [{ calendar: 'a|work', calendar_id: 'work', calendar_name: 'Work', color: null }],
  created: null,
  draft: 0,
  recurrence_id_time_zone: '',
  privacy: 'public',
  free_busy_status: 'busy',
  locations: [],
  alerts: [],
  use_default_alerts: 0,
  created_utc: '',
  updated_utc: '',
  origin: true,
  may_invite_self: 0,
  may_invite_others: 0,
  hide_attendees: 0,
  creation: '',
  modified: '',
  sequence: 0,
  links: [],
  participants: [],
  keywords: [],
})

it('keeps the second move of an event on screen while the first move is read back', async () => {
  let start = '2026-12-17T10:00:00'
  let windowReads = 0
  let holdSecond: ((response: Response) => void) | undefined
  const reply = (message: unknown, status = 200) =>
    new Response(JSON.stringify(status < 400 ? { message } : { exc_type: 'ValidationError' }), {
      status,
    })
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).includes('get_calendar_events_with_shared')) {
      windowReads += 1
      return reply([stored(start)])
    }
    const body = JSON.parse(String(init?.body))
    if (body.start === '2026-12-17T11:00:00') {
      start = body.start
      return reply(null)
    }
    return new Promise<Response>((resolve) => (holdSecond = resolve))
  })
  const engine = createApiClient(
    { calendar: async () => registration },
    { transport: createTransport({ fetch, retryBaseMs: 0 }) },
  )
  clients.push(engine)
  const scope = effectScope()
  scopes.push(scope)
  const events = scope.run(() => engine.useQuery(api.events.sharedWindow, week))!
  const shown = () => events.data?.[0]?.start
  await vi.waitFor(() => expect(shown()).toBe('2026-12-17T10:00:00'))

  const move = (to: string) =>
    engine.client.mutation(
      api.events.update,
      { ...moveStandup(to), title: 'Standup', show_without_time: false },
      { silent: true },
    )
  await move('2026-12-17T11:00:00')
  const second = move('2026-12-17T12:00:00')
  const refused = expect(second).rejects.toMatchObject({ type: 'ValidationError' })
  await vi.waitFor(() => expect(windowReads).toBe(2))
  await vi.waitFor(() => expect(events.isFetching).toBe(false))
  expect(shown()).toBe('2026-12-17T12:00:00')

  await vi.waitFor(() => expect(holdSecond).toBeDefined())
  holdSecond!(reply(null, 417))
  await refused
  expect(shown()).toBe('2026-12-17T11:00:00')
})
