import { describe, expect, it } from 'vitest'

import { moveRefs } from './move-refs.js'

describe('moveRefs', () => {
  it.each(['June', 'जून', 'มิถุนายน'])('follows cells moved on the tab %s', (name) => {
    const move = {
      from: { sheet: name, rect: { r0: 0, c0: 0, r1: 4, c1: 0 } },
      to: name,
      dr: 1,
      dc: 0,
    }
    expect(moveRefs(`=SUM(${name}!A1:A5)`, move, { sheet: 'Sheet1' })).toBe(`=SUM(${name}!A2:A6)`)
  })
})
