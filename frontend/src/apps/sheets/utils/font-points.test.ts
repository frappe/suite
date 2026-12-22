import { describe, expect, it } from 'vitest'

import { ptToPx, pxToPt } from './font-points.js'

describe('font points', () => {
  it('shows pixels as points, to the nearest half', () => {
    expect(pxToPt(13)).toBe(10)
    expect(pxToPt(14)).toBe(10.5)
    expect(pxToPt(16)).toBe(12)
    expect(pxToPt(19)).toBe(14.5)
    expect(pxToPt(18.67)).toBe(14)
    expect(pxToPt(72)).toBe(54)
  })

  it('turns points into pixels, keeping fractions', () => {
    expect(ptToPx(12)).toBe(16)
    expect(ptToPx(10)).toBe(13.33)
    expect(ptToPx(10.5)).toBe(14)
    expect(ptToPx(14)).toBe(18.67)
  })

  it('a typed size reads back as the same size', () => {
    for (let pt = 6; pt <= 54; pt += 0.5) expect(pxToPt(ptToPx(pt))).toBe(pt)
  })
})
