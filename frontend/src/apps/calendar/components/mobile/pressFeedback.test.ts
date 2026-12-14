import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createPressFeedback } from '@/apps/calendar/components/mobile/pressFeedback'

const HOUR = 60

// A day's hour grid as frappe-ui draws it: 24 rows of HOUR px, in a positioned grid.
function hourGrid() {
  const grid = document.createElement('div')
  grid.dataset.timeGrid = ''
  for (let hour = 0; hour < 24; hour++) {
    const row = document.createElement('div')
    row.dataset.timeAttr = hour ? `${hour}:00` : ''
    row.getBoundingClientRect = () => DOMRect.fromRect({ y: hour * HOUR, height: HOUR })
    grid.append(row)
  }
  document.body.append(grid)
  return grid
}
const rowAt = (grid: Element, hour: number) => grid.querySelectorAll('[data-time-attr]')[hour]!
const finger = (y: number) => fromPartial<Touch>({ clientY: y, screenX: 100, screenY: y })
const band = () => document.querySelector<HTMLElement>('[data-press-band]')
const marked = () => ({ top: band()!.style.top, height: band()!.style.height })

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('pressing the hour grid on a phone', () => {
  it('outlines the hour the new event would take, centred on the finger', () => {
    vi.useFakeTimers()
    const grid = hourGrid()
    const feedback = createPressFeedback()

    // At the top of 8:00 the event is 7:30 to 8:30, across two rows.
    feedback.press(rowAt(grid, 8), finger(8 * HOUR + 2))
    vi.advanceTimersByTime(150)
    expect(marked()).toEqual({ top: `${7.5 * HOUR}px`, height: `${HOUR}px` })

    // Halfway down 8:00 it is 8:00 to 9:00.
    feedback.press(rowAt(grid, 8), finger(8.5 * HOUR))
    vi.advanceTimersByTime(150)
    expect(marked()).toEqual({ top: `${8 * HOUR}px`, height: `${HOUR}px` })
  })

  it('keeps the outline inside the day at either end', () => {
    vi.useFakeTimers()
    const grid = hourGrid()
    const feedback = createPressFeedback()

    feedback.press(rowAt(grid, 0), finger(2))
    vi.advanceTimersByTime(150)
    expect(marked()).toEqual({ top: '0px', height: `${HOUR}px` })

    feedback.press(rowAt(grid, 23), finger(24 * HOUR - 2))
    vi.advanceTimersByTime(150)
    expect(marked()).toEqual({ top: `${23.5 * HOUR}px`, height: `${HOUR / 2}px` })
  })

  it('fades the outline as the finger lifts, then takes it away', () => {
    vi.useFakeTimers()
    const grid = hourGrid()
    const feedback = createPressFeedback()

    feedback.press(rowAt(grid, 8), finger(8.5 * HOUR))
    vi.advanceTimersByTime(150)
    feedback.release()
    expect(band()?.hasAttribute('data-released')).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(band()).toBeNull()
  })
})
