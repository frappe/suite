import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

import { useCalendarSearchFilters } from './useCalendarSearchFilters'

vi.mock('frappe-ui', () => ({
  createResource: () => reactive({ data: undefined, fetch: vi.fn() }),
}))

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.restoreAllMocks())

const named = (value: string) => (value === 'te|s' ? 'Milestones' : value)

describe('useCalendarSearchFilters', () => {
  it('asks for nothing until something is filled in', () => {
    const { params, isNarrowed, badges } = useCalendarSearchFilters()

    expect(isNarrowed.value).toBe(false)
    expect(badges(named)).toEqual([])
    expect(Object.values(params.value).filter((v) => v !== undefined)).toEqual([])
  })

  it('counts a filter with no words typed as a search', () => {
    const { filter, isNarrowed } = useCalendarSearchFilters()

    filter.attendee = 'sydel@frappe.io'

    expect(isNarrowed.value).toBe(true)
  })

  it('does not count blank space as a filter', () => {
    const { filter, isNarrowed, params } = useCalendarSearchFilters()

    filter.organizer = '   '

    expect(isNarrowed.value).toBe(false)
    expect(params.value.organizer).toBeUndefined()
  })

  it('widens a picked day to the whole of it', () => {
    const browser = Intl.DateTimeFormat().resolvedOptions()
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...browser,
      timeZone: 'Asia/Kolkata',
    })
    const { filter, params } = useCalendarSearchFilters()

    filter.after = '2026-07-01'
    filter.before = '2026-07-31'

    expect(params.value.after).toBe('2026-06-30T18:30:00Z')
    expect(params.value.before).toBe('2026-07-31T18:29:59Z')
  })

  it('closes the range on the same day when only its start is picked', () => {
    const { filter } = useCalendarSearchFilters()

    filter.after = '2026-07-01'

    expect(filter.before).toBe('2026-07-01')
  })

  it('closes the range on the same day when only its end is picked', () => {
    const { filter } = useCalendarSearchFilters()

    filter.before = '2026-07-31'

    expect(filter.after).toBe('2026-07-31')
  })

  it('leaves a range the reader closed themselves alone', () => {
    const { filter } = useCalendarSearchFilters()

    filter.after = '2026-07-01'
    filter.before = '2026-07-31'
    filter.after = '2026-07-06'

    expect(filter.before).toBe('2026-07-31')
  })

  it('leaves one end standing when the other is removed', () => {
    const { filter, removeFilter } = useCalendarSearchFilters()

    filter.after = '2026-07-01'
    filter.before = '2026-07-31'
    removeFilter('after')

    expect(filter.after).toBe('')
    expect(filter.before).toBe('2026-07-31')
  })

  it('names a calendar badge by the calendar, not its id', () => {
    const { filter, badges } = useCalendarSearchFilters()

    filter.calendar = 'te|s'

    expect(badges(named)).toEqual([{ key: 'calendar', label: 'Calendar', value: 'Milestones' }])
  })

  it('puts a removed filter back the way it started', () => {
    const { filter, badges, removeFilter } = useCalendarSearchFilters()

    filter.attendee = 'sydel@frappe.io'
    filter.calendar = 'te|s'
    removeFilter('attendee')
    removeFilter('calendar')

    expect(badges(named)).toEqual([])
  })

  it("keeps one search's filters out of another", () => {
    const first = useCalendarSearchFilters()
    const second = useCalendarSearchFilters()

    first.filter.attendee = 'sydel@frappe.io'

    expect(second.filter.attendee).toBe('')
  })
})
