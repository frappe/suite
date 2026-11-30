import { beforeEach, describe, expect, it, vi } from 'vitest'

import { lastCalendarView, rememberCalendarView } from './lastView'

const KEY = 'calendar-view'

describe('rememberCalendarView', () => {
  beforeEach(() => localStorage.clear())

  it('ignores anything that is not a view', () => {
    rememberCalendarView('calendar-week')
    for (const name of ['calendar-profile', 'calendar-root-shortcut', 'mail-inbox', undefined])
      rememberCalendarView(name)
    expect(localStorage.getItem(KEY)).toBe('calendar-week')
  })

  it('hands back any of the four views', () => {
    for (const name of ['calendar-agenda', 'calendar-day', 'calendar-week', 'calendar-month']) {
      rememberCalendarView(name)
      expect(lastCalendarView()).toBe(name)
    }
  })
})

describe('lastCalendarView', () => {
  beforeEach(() => localStorage.clear())

  it('has nothing to say before a view has been opened', () => {
    expect(lastCalendarView()).toBeNull()
  })

  it('declines a value that is not a view', () => {
    localStorage.setItem(KEY, 'calendar-timeline')
    expect(lastCalendarView()).toBeNull()
  })

  it('falls back when storage cannot be read or written', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })

    expect(() => rememberCalendarView('calendar-week')).not.toThrow()
    expect(lastCalendarView()).toBeNull()

    getItem.mockRestore()
    setItem.mockRestore()
  })
})
