import { describe, expect, it } from 'vitest'

import { placeBeside, type PlaceOptions } from './place-floating'

const cellRect = (r: number, c: number) => ({
  x: 50 + 100 * c,
  y: 24 + 24 * r,
  width: 100,
  height: 24,
})

function place(values: string[], over: Partial<PlaceOptions> = {}) {
  const has = new Set(values)
  return placeBeside({
    source: { r0: 0, c0: 0, r1: 4, c1: 1 },
    size: { width: 220, height: 300 },
    cellRect,
    hasValue: (r, c) => has.has(`${r},${c}`),
    view: { w: 1200, h: 700 },
    min: { x: 50, y: 24 },
    ...over,
  })
}

describe('placeBeside', () => {
  it('goes right of the source, level with its first row', () => {
    expect(place([])).toEqual({ x: 266, y: 24 })
  })

  it('moves right past every value it would cover', () => {
    expect(place(['0,2', '8,4'])).toEqual({ x: 50 + 500 + 16, y: 24 })
  })

  it('goes below, past values, when the right side does not fit', () => {
    expect(place(['6,0'], { view: { w: 400, h: 2000 } })).toEqual({ x: 50, y: 24 + 24 * 7 + 16 })
  })

  it('stays inside the view when neither side fits', () => {
    expect(place([], { view: { w: 400, h: 300 } })).toEqual({ x: 180, y: 24 })
  })

  it('goes right past a box it would cover', () => {
    const chart = { x: 266, y: 24, width: 480, height: 320 }
    expect(place([], { avoid: [chart] })).toEqual({ x: 266 + 480 + 16, y: 24 })
  })

  it('goes right past every box in a stack', () => {
    const avoid = [0, 1, 2].map((i) => ({
      x: 266 + 28 * i,
      y: 24 + 28 * i,
      width: 480,
      height: 320,
    }))
    expect(place([], { avoid })).toEqual({ x: 322 + 480 + 16, y: 24 })
  })

  it('goes below a box at the view edge when neither side fits', () => {
    const chart = { x: 180, y: 24, width: 220, height: 300 }
    const view = { w: 400, h: 300 }
    expect(place([], { avoid: [chart], view })).toEqual({ x: 180, y: 24 + 300 + 16 })
  })

  it('goes below a box when the right side does not fit', () => {
    const chart = { x: 266, y: 24, width: 480, height: 320 }
    const view = { w: 800, h: 2000 }
    expect(place([], { avoid: [chart], view })).toEqual({ x: 50, y: 24 + 320 + 16 })
  })

  it('ignores boxes it would not cover', () => {
    const far = { x: 900, y: 500, width: 100, height: 100 }
    expect(place([], { avoid: [far] })).toEqual({ x: 266, y: 24 })
  })
})
