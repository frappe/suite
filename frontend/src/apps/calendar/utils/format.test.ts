import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { beforeAll, describe, expect, it } from 'vitest'

import { formatAlertPhrase, getRepeatMessage } from './format'

beforeAll(() => {
  window.__ = (text: string, args?: (string | number)[]) =>
    args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)])) : text
})

describe('getRepeatMessage', () => {
  it('describes an ordinary rule', () => {
    expect(
      getRepeatMessage(
        fromPartial<import('./format').RecurrenceRule>({ frequency: 'weekly', interval: 1 }),
      ),
    ).toBe('Every week')
  })

  it('names the days of a weekly rule in week order', () => {
    const byDay = ['tu', 'we', 'mo', 'th', 'fr'].map((day) => ({ day }))
    expect(
      getRepeatMessage(
        fromPartial<import('./format').RecurrenceRule>({ frequency: 'weekly', interval: 1, byDay }),
      ),
    ).toBe('Every week on Monday, Tuesday, Wednesday, Thursday, Friday')
  })

  it('starts the week on Sunday, as the grid does', () => {
    const byDay = ['sa', 'su'].map((day) => ({ day }))
    expect(
      getRepeatMessage(
        fromPartial<import('./format').RecurrenceRule>({ frequency: 'weekly', interval: 1, byDay }),
      ),
    ).toBe('Every week on Sunday, Saturday')
  })

  it('keeps a day it does not recognise, at the end', () => {
    const byDay = [{ day: 'xx' }, { day: 'mo' }]
    expect(
      getRepeatMessage(
        fromPartial<import('./format').RecurrenceRule>({ frequency: 'weekly', interval: 1, byDay }),
      ),
    ).toContain('Monday')
  })

  it('is unchanged for a rule naming one nth day', () => {
    expect(
      getRepeatMessage(
        fromPartial<import('./format').RecurrenceRule>({
          frequency: 'monthly',
          interval: 1,
          byDay: [{ day: 'tu', nthOfPeriod: 2 }],
        }),
      ),
    ).toBe('Every month on the 2nd Tuesday')
  })

  it('says nothing about a rule it cannot read', () => {
    expect(getRepeatMessage(fromPartial<import('./format').RecurrenceRule>({}))).toBe('')
    expect(
      getRepeatMessage(fromAny<Parameters<typeof getRepeatMessage>[0], unknown>(undefined)),
    ).toBe('')
    expect(getRepeatMessage(fromPartial<import('./format').RecurrenceRule>({ interval: 1 }))).toBe(
      '',
    )
  })
})

describe('formatAlertPhrase', () => {
  const offset = (number: number, unit: string, extra = {}) => ({
    type: 'OffsetTrigger',
    number,
    unit,
    direction: -1,
    relative_to: 'Start',
    ...extra,
  })

  it('reads an offset as a phrase, singular and plural', () => {
    expect(formatAlertPhrase(offset(10, 'minutes'))).toBe('Notification 10 minutes before start')
    expect(formatAlertPhrase(offset(1, 'days'))).toBe('Notification 1 day before start')
    expect(formatAlertPhrase(offset(2, 'days'))).toBe('Notification 2 days before start')
  })

  it('keeps direction and anchor', () => {
    expect(formatAlertPhrase(offset(1, 'hours', { direction: 1 }))).toBe(
      'Notification 1 hour after start',
    )
    expect(formatAlertPhrase(offset(15, 'minutes', { relative_to: 'End' }))).toBe(
      'Notification 15 minutes before end',
    )
  })

  it('names how the reader is told', () => {
    expect(formatAlertPhrase(offset(10, 'minutes', { action: 'Email' }))).toBe(
      'Email 10 minutes before start',
    )
    expect(formatAlertPhrase(offset(10, 'minutes', { action: 'Display' }))).toBe(
      'Notification 10 minutes before start',
    )
  })

  it('names the event start rather than a zero offset', () => {
    expect(formatAlertPhrase(offset(0, 'minutes'))).toBe('Notification at time of event')
  })

  it('spells an absolute trigger the way the row reads it', () => {
    expect(formatAlertPhrase({ type: 'AbsoluteTrigger', date: '2026-09-08', time: '09:00' })).toBe(
      'Notification on 8 Sep at 9:00 am',
    )
  })
})
