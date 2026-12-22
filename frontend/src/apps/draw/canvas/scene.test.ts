import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'

import {
  closedLoop,
  copyFreeDraw,
  isClosedFreeDraw,
  moveFreeDraw,
  type FreeDrawShape,
} from './scene'

const legacyStroke = {
  id: 'stroke',
  kind: 'freedraw' as const,
  x: 12,
  y: 23,
  width: 28,
  height: 27,
  rotation: 0,
  cornerRadius: 0,
  points: [
    { x: 12, y: 23 },
    { x: 40, y: 50 },
  ],
  simulatePressure: true,
}

it('copies legacy freehand artwork without requiring pressure samples', () => {
  const original = structuredClone(legacyStroke)
  const copy = copyFreeDraw(fromPartial<FreeDrawShape>(legacyStroke))

  expect(copy).toEqual({ ...legacyStroke, pressures: [0.5, 0.5] })
  expect(copy.points).not.toBe(legacyStroke.points)
  expect(copy.points[0]).not.toBe(legacyStroke.points[0])
  expect(legacyStroke).toEqual(original)
})

it('moves freehand points and bounds together without changing the source', () => {
  const original = { ...legacyStroke, pressures: [0.4, 0.8] }
  const moved = moveFreeDraw(original, { x: 10, y: -5 })

  expect(moved).toMatchObject({
    x: 22,
    y: 18,
    width: 28,
    height: 27,
    points: [
      { x: 22, y: 18 },
      { x: 50, y: 45 },
    ],
  })
  expect(moved.pressures).toEqual([0.4, 0.8])
  expect(original).toEqual({ ...legacyStroke, pressures: [0.4, 0.8] })
})

describe('closing a hand-drawn loop', () => {
  const pressures = (count: number) => Array.from({ length: count }, (_, index) => index / 10)
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ]

  it('closes a loop whose end lands a few pixels from its start', () => {
    const points = [...square, { x: 4, y: 7 }]
    const closed = closedLoop({ points, pressures: pressures(5) }, 12)

    expect(closed?.points).toEqual([...square, { x: 0, y: 0 }])
    expect(closed?.pressures).toEqual([0, 0.1, 0.2, 0.3, 0])
    expect(isClosedFreeDraw(closed!)).toBe(true)
  })

  it('closes a loop drawn past its start, trimming the short overshoot', () => {
    const points = [...square, { x: 0, y: 30 }, { x: 0, y: -20 }]
    const closed = closedLoop({ points, pressures: pressures(6) }, 12)

    expect(closed?.points).toEqual([...square, { x: 0, y: 30 }, { x: 0, y: 0 }])
    expect(isClosedFreeDraw(closed!)).toBe(true)
  })

  it('leaves an open stroke, and a long tail drawn on after passing the start, open', () => {
    expect(closedLoop({ points: [...square, { x: 0, y: 40 }], pressures: [] }, 12)).toBeUndefined()
    const tail = [
      { x: 0, y: -100 },
      { x: -100, y: -100 },
    ]
    expect(closedLoop({ points: [...square, ...tail], pressures: [] }, 12)).toBeUndefined()
  })

  it('measures the gap in screen pixels, so the same loop closes when zoomed out', () => {
    const points = [...square, { x: 0, y: 20 }]

    expect(closedLoop({ points, pressures: [] }, 12)).toBeUndefined()
    expect(closedLoop({ points, pressures: [] }, 12 / 0.5)?.points.at(-1)).toEqual({ x: 0, y: 0 })
  })
})
