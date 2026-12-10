import { describe, expect, it } from 'vitest'

import { movedRange, movedRect, moveRefs } from './move-refs.js'

const cutA1A5 = {
  from: { sheet: 'Main', rect: { r0: 0, c0: 0, r1: 4, c1: 0 } },
  to: 'Main',
  dr: 0,
  dc: 3,
}

describe('movedRange', () => {
  it('moves a range the cut covers whole', () => {
    expect(movedRange('Main', 'A1:A5', cutA1A5)).toEqual({ sheet: 'Main', range: 'D1:D5' })
    expect(movedRange('main', '$A$2:$A$3', cutA1A5)).toEqual({ sheet: 'Main', range: '$D$2:$D$3' })
    expect(movedRange('Main', 'A1:A5', { ...cutA1A5, to: 'Data' })).toEqual({
      sheet: 'Data',
      range: 'D1:D5',
    })
  })

  it('keeps a range the cut covers only in part, or on another tab', () => {
    expect(movedRange('Main', 'A1:B5', cutA1A5)).toBeNull()
    expect(movedRange('Main', 'A1:A6', cutA1A5)).toBeNull()
    expect(movedRange('Data', 'A1:A5', cutA1A5)).toBeNull()
  })
})

describe('movedRect', () => {
  it('shifts a rect inside the cut and keeps one that sticks out', () => {
    expect(movedRect({ r0: 1, c0: 0, r1: 4, c1: 0 }, cutA1A5)).toEqual({
      r0: 1,
      c0: 3,
      r1: 4,
      c1: 3,
    })
    expect(movedRect({ r0: 1, c0: 0, r1: 5, c1: 0 }, cutA1A5)).toBeNull()
  })
})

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
