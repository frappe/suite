import { afterEach, describe, expect, it, vi } from 'vitest'

import { useQuickCreate } from '@/apps/calendar/composables/useQuickCreate'

describe('useQuickCreate', () => {
  afterEach(() => vi.useRealTimers())

  it('hands the full form the clicked hour, the title and the picked calendar', () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-16', time: '14:30', allDay: false }, null)
    Object.assign(quick.slot.value!, { title: '  Design sync ', calendar: 'ih|work' })

    expect(quick.draft()).toEqual({
      title: 'Design sync',
      start: { date: '2026-12-16', time: '14:30' },
      end: { date: '2026-12-16', time: '15:30' },
      calendar: 'ih|work',
    })
  })

  it('keeps the block on the grid after the popover closes, until the saved draft replaces it', () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-16', time: '14:00', allDay: false }, null)
    quick.slot.value!.title = 'Design sync'
    quick.hold()
    quick.close()

    expect(quick.rows.value).toMatchObject([
      { title: 'Design sync', fromDate: '2026-12-16', fromTime: '14:00', isDraft: true },
    ])
    quick.release()
    expect(quick.rows.value).toEqual([])
  })

  it('draws the first block in the default calendar colour before the popover loads', () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-16', time: '14:00', allDay: false }, null, {
      calendar: 'ih|personal',
      color: 'blue',
    })

    expect(quick.row.value?.color).toBe('blue')
  })

  it('draws a leave application as a whole day in the leave colour', () => {
    const quick = useQuickCreate(() => 'amber')
    quick.open({ date: '2026-12-16', time: '14:00', allDay: false }, null, {
      calendar: 'ih|personal',
      color: 'blue',
    })
    Object.assign(quick.slot.value!, { kind: 'leave', title: 'Design sync' })

    expect(quick.row.value).toMatchObject({
      title: 'Leave',
      isAllDay: true,
      color: 'amber',
    })

    quick.slot.value!.leaveType = 'Privilege Leave'
    expect(quick.row.value?.title).toBe('Privilege Leave')
  })

  it('ends a click in the last half hour on the same day', () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-16', time: '23:30', allDay: false }, null)

    expect(quick.draft()?.end).toEqual({ date: '2026-12-16', time: '23:45' })
  })

  it('drafts an all-day click without times, on the calendar picked last time', () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-16', time: '09:00', allDay: false }, null)
    quick.slot.value!.calendar = 'ih|work'
    quick.close()

    quick.open({ date: '2026-12-18', time: null, allDay: true }, null, {
      calendar: 'ih|personal',
      color: 'green',
    })

    expect(quick.draft()).toEqual({
      title: '',
      start: { date: '2026-12-18', time: undefined },
      end: { date: '2026-12-18', time: undefined },
      calendar: 'ih|work',
    })
  })

  it('starts a click with no hour at 10 am on another day, at the next hour today', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 17, 17, 8))
    const quick = useQuickCreate()

    quick.open({ date: '2026-12-21', time: null, allDay: true }, null)
    expect(quick.slot.value).toMatchObject({ startTime: '10:00', endTime: '11:00' })

    quick.open({ date: '2026-12-17', time: null, allDay: true }, null)
    expect(quick.slot.value).toMatchObject({ startTime: '18:00', endTime: '19:00' })
  })

  it('moves the draft to where its block is dropped', () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-18', time: '13:30', allDay: false }, null)

    quick.moveTo({ fromDate: '2026-12-16', fromTime: '14:30:00', toTime: '16:30:00' })

    expect(quick.draft()).toMatchObject({
      start: { date: '2026-12-16', time: '14:30' },
      end: { date: '2026-12-16', time: '16:30' },
    })
  })

  it("keeps a multi-day slot's length when it moves", () => {
    const quick = useQuickCreate()
    quick.open({ date: '2026-12-21', time: null, allDay: true }, null)
    quick.slot.value!.endDate = '2026-12-23'

    quick.moveTo({ fromDate: '2026-12-28' })

    expect(quick.draft()).toMatchObject({
      start: { date: '2026-12-28' },
      end: { date: '2026-12-30' },
    })
    expect(quick.row.value).toMatchObject({ fromDate: '2026-12-28', toDate: '2026-12-30' })
  })
})
