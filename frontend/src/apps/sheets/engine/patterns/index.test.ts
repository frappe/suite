import { describe, expect, it } from 'vitest'

import { detectSeries } from './index.js'
import { timeDetector } from './time.js'

describe('detectSeries with no source cells', () => {
  it('finds no series', () => {
    expect(detectSeries([])).toBeNull()
  })

  it('the time detector alone finds none either', () => {
    expect(timeDetector.detect([])).toBeNull()
  })

  it('still continues a time series', () => {
    const series = detectSeries(['9:00', '9:30'])
    expect(series?.kind).toBe('time')
    expect(series?.next(1, 1)).toBe('10:00')
  })
})

describe('detectSeries with a date order', () => {
  it('steps one date by a day in the sheet order', () => {
    expect(detectSeries(['3/4/2026'])?.next(1)).toBe('3/5/2026')
    expect(detectSeries(['3/4/2026'], 'mdy')?.next(1)).toBe('3/5/2026')
    expect(detectSeries(['3/4/2026'], 'dmy')?.next(1)).toBe('4/4/2026')
  })

  it('steps a series by its day in the sheet order', () => {
    expect(detectSeries(['3/8/2026', '3/9/2026'], 'mdy')?.next(1)).toBe('3/10/2026')
    expect(detectSeries(['8/3/2026', '9/3/2026'], 'dmy')?.next(1)).toBe('10/3/2026')
  })

  it('reads a date that only fits the other order in that order', () => {
    expect(detectSeries(['25/12/2026'], 'mdy')?.next(1)).toBe('26/12/2026')
    expect(detectSeries(['12/25/2026'], 'dmy')?.next(1)).toBe('12/26/2026')
  })
})
