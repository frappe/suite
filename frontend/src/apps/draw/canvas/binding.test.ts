import { describe, expect, it } from 'vitest'

import {
  bindTargetAt,
  createFollower,
  detachUnless,
  drawnLine,
  remapBindings,
  routeLine,
} from './binding'
import { outlinePoint, strokeEdgePoint } from './outline'
import type { DiamondShape, EllipseShape, LineShape, LineSpot, RectangleShape } from './scene'
import type { Shape } from './selection'

const box = (id: string, x: number, y: number, width = 100, height = 50): RectangleShape => ({
  id,
  x,
  y,
  width,
  height,
  rotation: 0,
  cornerRadius: 8,
})

const arrow = (start: { x: number; y: number }, end: { x: number; y: number }): LineShape => ({
  id: 'arrow-1',
  kind: 'arrow',
  start,
  end,
})

function close(point: { x: number; y: number }, x: number, y: number) {
  expect(point.x).toBeCloseTo(x, 6)
  expect(point.y).toBeCloseTo(y, 6)
}

describe('finding the shape an arrow end attaches to', () => {
  const a = box('a', 0, 0)
  const b = box('b', 50, 0)

  it('attaches when the pointer is inside a shape, picking the top one', () => {
    expect(bindTargetAt([a, b], { x: 60, y: 10 }, 1)?.id).toBe('b')
    expect(bindTargetAt([a, b], { x: 20, y: 10 }, 1)?.id).toBe('a')
  })

  it('attaches within 8 screen pixels of the edge, at any zoom', () => {
    expect(bindTargetAt([a], { x: 107.5, y: 10 }, 1)?.id).toBe('a')
    expect(bindTargetAt([a], { x: 108.5, y: 10 }, 1)).toBeUndefined()
    expect(bindTargetAt([a], { x: 100 + 3.9, y: 10 }, 2)?.id).toBe('a')
    expect(bindTargetAt([a], { x: 100 + 4.1, y: 10 }, 2)).toBeUndefined()
    expect(bindTargetAt([a], { x: 100 + 15, y: 10 }, 0.5)?.id).toBe('a')
  })

  it('measures the gap to an ellipse, a diamond and a rotated box from their outlines', () => {
    const ellipse: EllipseShape = { ...box('e', 0, 0, 100, 100), kind: 'ellipse' }
    expect(bindTargetAt([ellipse], { x: 2, y: 2 }, 1)).toBeUndefined()
    expect(bindTargetAt([ellipse], { x: 105, y: 50 }, 1)?.id).toBe('e')
    const diamond: Shape = { ...box('d', 0, 0, 100, 100), kind: 'diamond' }
    expect(bindTargetAt([diamond], { x: 5, y: 5 }, 1)).toBeUndefined()
    expect(bindTargetAt([diamond], { x: 105, y: 50 }, 1)?.id).toBe('d')
    const turned = { ...box('r', 0, 0, 100, 100), rotation: 45 }
    expect(bindTargetAt([turned], { x: 50, y: -30 }, 1)).toBeUndefined()
    expect(bindTargetAt([turned], { x: 50, y: -24 }, 1)?.id).toBe('r')
  })

  it('never attaches to lines, freehand strokes or an excluded shape', () => {
    const line: Shape = arrow({ x: 0, y: 0 }, { x: 10, y: 10 })
    const stroke: Shape = {
      ...box('s', 0, 0),
      kind: 'freedraw',
      points: [{ x: 0, y: 0 }],
      pressures: [0.5],
      simulatePressure: true,
    }
    expect(bindTargetAt([line, stroke], { x: 5, y: 5 }, 1)).toBeUndefined()
    expect(bindTargetAt([a], { x: 5, y: 5 }, 1, ['a'])).toBeUndefined()
  })
})

describe('the point where an attached end sits', () => {
  it('is on the outline, on the way from the centre to the aim', () => {
    close(outlinePoint(box('a', 0, 0), { x: 300, y: 25 }), 100, 25)
    close(outlinePoint(box('a', 0, 0), { x: 50, y: -300 }), 50, 0)
    const ellipse: EllipseShape = { ...box('e', 0, 0, 100, 50), kind: 'ellipse' }
    close(outlinePoint(ellipse, { x: 50, y: 300 }), 50, 50)
    const diamond: DiamondShape = { ...box('d', 0, 0, 100, 100), kind: 'diamond' }
    close(outlinePoint(diamond, { x: 300, y: 300 }), 75, 75)
  })

  it('touches the outer edge of the drawn border on sides, rounded corners and diamond tips', () => {
    const thick = { ...box('t', 0, 0), cornerRadius: 0, strokeWidth: 8 }
    close(strokeEdgePoint(thick, { x: -300, y: 25 }, 4), -4, 25)
    const rounded = { ...box('r', 0, 0), cornerRadius: 10 }
    const corner = strokeEdgePoint(rounded, { x: 300, y: -125 }, 1)
    expect(Math.hypot(corner.x - 90, corner.y - 10)).toBeCloseTo(11, 5)
    const sharp: DiamondShape = { ...box('d', 0, 0, 100, 50), kind: 'diamond', cornerRadius: 0 }
    close(strokeEdgePoint(sharp, { x: 300, y: 25 }, 1), 100 + Math.hypot(1, 2), 25)
    const soft: DiamondShape = { ...sharp, cornerRadius: 12 }
    const drawnTip = outlinePoint(soft, { x: 300, y: 25 })
    close(strokeEdgePoint(soft, { x: 300, y: 25 }, 1), drawnTip.x + 1, 25)
  })

  it('follows the shape when it is rotated', () => {
    const turned = { ...box('r', 0, 0, 100, 20), rotation: 90 }
    close(outlinePoint(turned, { x: 50, y: 300 }), 50, 60)
  })
})

describe('routing an attached line', () => {
  const a = box('a', 0, 0)
  const b = box('b', 300, 0)
  const shapes = new Map([
    ['a', a],
    ['b', b],
  ])
  const shapeOf = (id: string) => shapes.get(id)

  it('points both attached ends toward each other centres, just outside the outlines', () => {
    const routed = routeLine(
      {
        ...arrow({ x: 0, y: 0 }, { x: 0, y: 0 }),
        startBinding: { id: 'a' },
        endBinding: { id: 'b' },
      },
      shapeOf,
    )
    close(routed.start, 101, 25)
    close(routed.end, 299, 25)
  })

  it('aims an attached end at a free other end', () => {
    const routed = routeLine(
      { ...arrow({ x: 50, y: 400 }, { x: 0, y: 0 }), endBinding: { id: 'a' } },
      shapeOf,
    )
    close(routed.start, 50, 400)
    close(routed.end, 50, 51)
  })

  it('leaves a free line, and an end whose shape is gone, where they are', () => {
    const free = arrow({ x: 1, y: 2 }, { x: 3, y: 4 })
    expect(routeLine(free, shapeOf)).toBe(free)
    const orphan = { ...free, endBinding: { id: 'gone' } }
    expect(routeLine(orphan, shapeOf)).toEqual(orphan)
  })

  it('keeps a bent line bent the same way relative to its ends', () => {
    const routed = routeLine(
      {
        ...arrow({ x: 100, y: 25 }, { x: 300, y: 25 }),
        curve: { x: 200, y: -25 },
        startBinding: { id: 'a' },
        endBinding: { id: 'b' },
      },
      (id) => (id === 'b' ? box('b', 300, 100) : shapes.get(id)),
    )
    close(routed.start, 101, 25 + 100 / 6 + 1 / 3)
    close(routed.end, 299, 125 - 100 / 6 - 1 / 3)
    const curve = routed.curve
    if (typeof curve !== 'object') throw new Error('The bend should stay a control point')
    const middle = {
      x: (routed.start.x + routed.end.x) / 2,
      y: (routed.start.y + routed.end.y) / 2,
    }
    expect(Math.hypot(curve.x - middle.x, curve.y - middle.y)).toBeCloseTo(
      Math.hypot(routed.end.x - routed.start.x, routed.end.y - routed.start.y) / 4,
      6,
    )
  })
})

describe('moving shapes that arrows are attached to', () => {
  const a = box('a', 0, 0)
  const b = box('b', 300, 0)
  const tied: LineShape = {
    ...arrow({ x: 100, y: 25 }, { x: 300, y: 25 }),
    startBinding: { id: 'a' },
    endBinding: { id: 'b' },
  }

  function follower() {
    const made = createFollower()
    made.reset([a, b])
    return made
  }

  it('carries the attached ends along and leaves other lines untouched', () => {
    const loose = { ...arrow({ x: 0, y: 0 }, { x: 9, y: 9 }), id: 'loose' }
    const moved = follower().follow([tied, loose], [a, box('b', 300, 200)])
    expect(moved?.[1]).toBe(loose)
    close(moved![0]!.start, 89, 51)
    close(moved![0]!.end, 311, 199)
    expect(moved![0]!.startBinding).toEqual({ id: 'a' })
  })

  it('changes nothing when no attached shape moved, nor after the scene is replaced', () => {
    expect(follower().follow([tied], [{ ...a }, { ...b }])).toBeUndefined()
    const replaced = follower()
    replaced.reset([a, box('b', 300, 200)])
    expect(replaced.follow([tied], [a, box('b', 300, 200)])).toBeUndefined()
  })

  it('re-routes the ends when an attached shape gets rounder or a thicker border', () => {
    const made = follower()
    expect(made.follow([tied], [a, { ...b, cornerRadius: 20 }])).toBeDefined()
    expect(made.follow([tied], [a, { ...b, cornerRadius: 20, strokeWidth: 8 }])).toBeDefined()
  })

  it('frees the ends of a deleted shape where they are', () => {
    expect(follower().follow([tied], [a])).toEqual([
      { ...arrow({ x: 100, y: 25 }, { x: 300, y: 25 }), startBinding: { id: 'a' } },
    ])
  })
})

describe('copying and moving attached lines', () => {
  const tied: LineShape = {
    ...arrow({ x: 0, y: 0 }, { x: 1, y: 1 }),
    startBinding: { id: 'a' },
    endBinding: { id: 'b' },
  }

  it('re-points ends at copied shapes and frees ends whose shape was not copied', () => {
    expect(remapBindings(tied, new Map([['a', 'a-copy']]))).toEqual({
      ...arrow({ x: 0, y: 0 }, { x: 1, y: 1 }),
      startBinding: { id: 'a-copy' },
    })
    expect(remapBindings(tied, new Map())).toEqual(arrow({ x: 0, y: 0 }, { x: 1, y: 1 }))
    const at: LineSpot = [0, 0.5]
    const spotted = { ...tied, startBinding: { id: 'a', at } }
    expect(remapBindings(spotted, new Map([['a', 'a-copy']])).startBinding).toEqual({
      id: 'a-copy',
      at: [0, 0.5],
    })
  })

  it('frees the ends of a line moved without its shapes', () => {
    expect(detachUnless(tied, (id) => id === 'b')).toEqual({
      ...arrow({ x: 0, y: 0 }, { x: 1, y: 1 }),
      endBinding: { id: 'b' },
    })
    expect(detachUnless(tied, () => true)).toBe(tied)
  })
})

describe('drawing an attached end on the border at every zoom', () => {
  const target = { ...box('b', 300, 0, 100, 50), cornerRadius: 0, strokeWidth: 4 }
  const shapes = new Map<string, RectangleShape>([['b', target]])
  const lookup = (id: string) => shapes.get(id)
  const saved = routeLine(
    { ...arrow({ x: 0, y: 25 }, { x: 0, y: 25 }), endBinding: { id: 'b', at: [0, 0.5] } },
    lookup,
  )

  it('keeps the saved tip at 100%, and only moves it when drawn at other zooms', () => {
    close(saved.end, 298, 25)
    expect(drawnLine(saved, lookup, 1)).toBe(saved)
    for (const scale of [0.5, 2, 6]) close(drawnLine(saved, lookup, scale).end, 300 - 2 / scale, 25)
    expect(saved.end).toEqual({ x: 298, y: 25 })
  })

  it('touches the outline of a shape with no border, and leaves an end dropped inside alone', () => {
    shapes.set('b', { ...target, stroke: null })
    close(drawnLine(saved, lookup, 6).end, 300, 25)
    shapes.set('b', target)

    const spot: LineSpot = [0.2, 0.4]
    const inside = { ...saved, end: { x: 320, y: 20 }, endBinding: { id: 'b', at: spot } }
    expect(drawnLine(inside, lookup, 6).end).toEqual({ x: 320, y: 20 })
  })

  it('uses the same rule for an old end saved without a spot', () => {
    const old = routeLine(
      { ...arrow({ x: 0, y: 25 }, { x: 0, y: 0 }), endBinding: { id: 'b' } },
      lookup,
    )
    close(old.end, 298, 25)
    close(drawnLine(old, lookup, 6).end, 300 - 2 / 6, 25)
  })
})
