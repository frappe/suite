import { describe, expect, it } from 'vitest'

import { fitGroups } from './toolbarFit'

describe('fitGroups', () => {
  it('keeps every group when they all fit, with no room left for More tools', () => {
    expect(fitGroups([100, 100, 100], 304, 28, 2)).toBe(3)
  })

  it('keeps the groups that fit beside the More tools button', () => {
    expect(fitGroups([100, 100, 100], 300, 28, 2)).toBe(2)
    expect(fitGroups([100, 100, 100], 230, 28, 2)).toBe(1)
  })

  it('keeps no group when not even the first fits beside More tools', () => {
    expect(fitGroups([100, 100], 120, 28, 2)).toBe(0)
  })
})

describe('fitGroups with wider labels, as in another language', () => {
  it('only ever moves more groups into More tools, never brings one back', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let round = 0; round < 500; round++) {
      const widths = Array.from({ length: 2 + Math.floor(random() * 8) }, () => 20 + random() * 120)
      const wider = widths.map((width) => width * (1 + random() * 0.6))
      const room = 100 + random() * 900
      const kept = fitGroups(widths, room, 28, 2)
      const keptWider = fitGroups(wider, room, 28, 2)
      expect(keptWider).toBeLessThanOrEqual(kept)
    }
  })
})
