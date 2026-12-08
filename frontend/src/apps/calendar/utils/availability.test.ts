import { describe, expect, it } from 'vitest'

import {
  daysAwayIn,
  formSpan,
  ownConflicts,
  type BusyCandidate,
  type OwnBusyContext,
} from '@/apps/calendar/utils/availability'

const ZONE = 'Asia/Kolkata'
const ME = 'me@example.com'

const context: OwnBusyContext = {
  account: 'a1',
  ownEmails: [ME],
  calendars: [
    { name: 'a1|work', include_in_availability: 'All' },
    { name: 'a1|quiet', include_in_availability: 'None' },
    { name: 'a1|team', include_in_availability: 'Attending' },
  ],
}

let n = 0
const event = (overrides: Partial<BusyCandidate> = {}): BusyCandidate & { title: string } => ({
  title: `event ${++n}`,
  uid: `uid-${n}`,
  account: 'a1',
  start: '2026-11-24T14:00:00',
  duration: 'PT1H',
  time_zone: ZONE,
  status: 'Confirmed',
  free_busy_status: 'Busy',
  calendars: [{ calendar: 'a1|work' }],
  ...overrides,
})

const span = formSpan(
  { startDate: '2026-11-24', startTime: '14:00', endDate: '2026-11-24', endTime: '15:00' },
  ZONE,
)!
const conflicts = (events: BusyCandidate[], ctx = context) => ownConflicts(events, span, ctx, ZONE)

describe('ownConflicts', () => {
  it('finds a busy event in the same time', () => {
    const meeting = event({ start: '2026-11-24T14:30:00' })
    expect(conflicts([meeting])).toEqual([meeting])
  })

  it('does not count an event that only touches the time', () => {
    expect(conflicts([event({ start: '2026-11-24T13:00:00' })])).toEqual([])
    expect(conflicts([event({ start: '2026-11-24T15:00:00' })])).toEqual([])
  })

  it('reads a timed event in its own zone', () => {
    const vienna = event({ start: '2026-11-24T10:00:00', time_zone: 'Europe/Vienna' })
    expect(conflicts([vienna])).toEqual([vienna])
    expect(
      conflicts([event({ start: '2026-11-24T08:00:00', time_zone: 'Europe/Vienna' })]),
    ).toEqual([])
  })

  it('counts a busy all-day event for every hour of its days, on the writer’s own days', () => {
    const away = event({ start: '2026-11-24T00:00:00', duration: 'P1D', show_without_time: 1 })
    expect(conflicts([away])).toEqual([away])
    const dayBefore = event({ start: '2026-11-23T00:00:00', duration: 'P1D', show_without_time: 1 })
    expect(conflicts([dayBefore])).toEqual([])
  })

  it('leaves out what does not take the writer’s time', () => {
    expect(
      conflicts([
        event({ free_busy_status: 'Free' }),
        event({ status: 'Cancelled' }),
        event({
          participants: [{ email: `mailto:${ME.toUpperCase()}`, participation_status: 'DECLINED' }],
        }),
        event({ account: 'a2', calendars: [{ calendar: 'a2|cal' }] }),
        event({ account: 'external', calendars: [{ calendar: 'external|holidays' }] }),
        event({ calendars: [{ calendar: 'a1|quiet' }] }),
      ]),
    ).toEqual([])
  })

  it('counts an event that does not say whether it is busy', () => {
    const unsaid = event({ free_busy_status: '' })
    expect(conflicts([unsaid])).toEqual([unsaid])
  })

  it('never has the event being edited conflict with itself', () => {
    const editing = event({ uid: 'series' })
    expect(conflicts([editing], { ...context, uid: 'series' })).toEqual([])
  })

  it('counts only what the writer is on from a calendar that counts their attendance', () => {
    const team = { calendars: [{ calendar: 'a1|team' }] }
    const theirs = event({ ...team, participants: [{ email: 'other@example.com' }] })
    const mine = event({
      ...team,
      participants: [
        { email: 'other@example.com' },
        { email: ME, participation_status: 'ACCEPTED' },
      ],
    })
    const nobody = event(team)
    expect(conflicts([theirs, mine, nobody])).toEqual([mine, nobody])
  })

  it('lists the earliest first', () => {
    const later = event({ start: '2026-11-24T14:45:00' })
    const earlier = event({ start: '2026-11-24T13:30:00' })
    expect(conflicts([later, earlier])).toEqual([earlier, later])
  })
})

describe('daysAwayIn', () => {
  const day = (start: string, overrides: Partial<BusyCandidate> = {}) =>
    event({
      account: 'frappe',
      start: `${start}T00:00:00`,
      duration: 'P1D',
      time_zone: '',
      show_without_time: 1,
      calendars: [{ calendar: 'frappe|holidays' }],
      ...overrides,
    })

  it('finds the writer’s holidays and leave on the form’s days, though no calendar of the account holds them', () => {
    const holiday = day('2026-11-24')
    const leave = day('2026-11-23', { duration: 'P3D', calendars: [{ calendar: 'frappe|leave' }] })

    expect(daysAwayIn([day('2026-11-25'), leave, holiday], span, ZONE)).toEqual([leave, holiday])
    expect(daysAwayIn([day('2026-11-24', { status: 'Cancelled' })], span, ZONE)).toEqual([])
  })
})

describe('formSpan', () => {
  it('runs an all-day event to the start of the day after its last', () => {
    const days = formSpan({ isAllDay: true, startDate: '2026-11-24', endDate: '2026-11-25' }, ZONE)!
    expect(days.start.toISOString()).toBe('2026-11-23T18:30:00.000Z')
    expect(days.end.toISOString()).toBe('2026-11-25T18:30:00.000Z')
  })

  it('has no span while the form holds no valid range', () => {
    const at = { startDate: '2026-11-24', endDate: '2026-11-24' }
    expect(formSpan({ ...at, startTime: '15:00', endTime: '14:00' }, ZONE)).toBeNull()
    expect(formSpan({ ...at, startTime: '15:00' }, ZONE)).toBeNull()
    expect(
      formSpan({ isAllDay: true, startDate: '2026-11-24', endDate: '2026-11-23' }, ZONE),
    ).toBeNull()
  })
})
