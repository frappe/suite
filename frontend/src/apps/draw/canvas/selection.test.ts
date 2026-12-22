import { expect, it, vi } from 'vitest'

import { bounds, parseScene, readableScene, TooManyShapes, transformShape } from './selection'

vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))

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

it.each([
  ['not an array', '0.5'],
  ['wrong length', [0.5]],
  ['outside the pressure range', [0.5, 1.1]],
])('rejects supplied freehand pressure data that is %s', (_reason, pressures) => {
  expect(() => parseScene({ rectangles: [{ ...legacyStroke, pressures }], lines: [] })).toThrow(
    'Invalid free draw pressure',
  )
})

it('computes bounds for a scene at both the object and freehand point limits', () => {
  const points = Array.from({ length: 100_000 }, (_, index) => ({
    x: index,
    y: 100_000 - index,
  }))
  const stroke = { ...legacyStroke, points, pressures: Array<number>(points.length).fill(0.5) }
  const rectangles = Array.from({ length: 9_999 }, (_, index) => ({
    id: String(index),
    x: -index - 1,
    y: -2 * (index + 1),
    width: 1,
    height: 2,
    rotation: 0,
    cornerRadius: 0,
  }))

  expect(bounds([stroke, ...rectangles])).toMatchObject({
    x: -9_999,
    y: -19_998,
    width: 109_998,
    height: 119_998,
  })
  expect(
    transformShape(
      stroke,
      { id: 'selection', x: 0, y: 0, width: 99_999, height: 99_999, rotation: 0, cornerRadius: 0 },
      {
        id: 'selection',
        x: 10,
        y: 20,
        width: 199_998,
        height: 199_998,
        rotation: 0,
        cornerRadius: 0,
      },
    ),
  ).toMatchObject({ x: 10, y: 22, width: 199_998, height: 199_998 })
})

it('uses saved geometry for legacy empty strokes and returns no bounds for no shapes', () => {
  expect(bounds([{ ...legacyStroke, points: [], pressures: [] }])).toMatchObject({
    x: 12,
    y: 23,
    width: 28,
    height: 27,
  })
  expect(bounds([])).toBeUndefined()
})

it('skips a shape the canvas cannot read and keeps the rest', () => {
  const box = { id: 'box', x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
  const read = readableScene({
    rectangles: [box, { ...box, id: 'bad', x: 'left' }, { ...box, id: 'next', kind: 'star' }, box],
    lines: [{ id: 'line', kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }],
  })

  expect(read.scene.rectangles.map((shape) => shape.id)).toEqual(['box'])
  expect(read.scene.lines.map((shape) => shape.id)).toEqual(['line'])
  expect(read.skipped).toEqual(['bad', 'next', 'box'])
})

it('names too many shapes as its own reason', () => {
  const box = { x: 0, y: 0, width: 1, height: 1, rotation: 0, cornerRadius: 0 }
  const rectangles = Array.from({ length: 10001 }, (_, index) => ({ ...box, id: `b${index}` }))

  expect(() => readableScene({ rectangles, lines: [] })).toThrow(TooManyShapes)
  expect(() => parseScene({ rectangles, lines: [] })).toThrow(TooManyShapes)
})

it('keeps a readable shape whose id an unreadable one used first', () => {
  const box = { id: 'x', x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
  const read = readableScene({ rectangles: [{ ...box, x: 'left' }, box], lines: [] })

  expect(read.scene.rectangles.map((shape) => shape.id)).toEqual(['x'])
  expect(read.skipped).toEqual(['x'])
})

it('frames a bent line in a group by its drawn curve, so snapping and the frame see the bulge', () => {
  const box = { id: 'a', x: 0, y: 0, width: 100, height: 50, rotation: 0, cornerRadius: 0 }
  const bent = {
    id: 'bent',
    kind: 'line' as const,
    start: { x: 0, y: 100 },
    end: { x: 100, y: 100 },
    curve: { x: 50, y: 200 },
  }

  expect(bounds([box, bent])).toMatchObject({ x: 0, y: 0, width: 100, height: 150 })
})
