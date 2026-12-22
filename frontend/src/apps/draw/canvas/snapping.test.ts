import { describe, expect, it } from 'vitest'

import type { Point } from './geometry'
import { resizeFromCorner, resizeFromEdge, rotatePoint } from './rectangle-interactions'
import {
  diamondFromPoints,
  diamondPath,
  type DiamondShape,
  type EllipseShape,
  type RectangleShape,
} from './scene'
import {
  alignmentGuidesAt,
  boundsFrom,
  snapMove,
  snapNewShape,
  snapNewShapeCorner,
  snapPoint,
  snapReferences,
  snapResize,
  snapResizeHandlePoint,
  snapScaledCorner,
  visualBounds,
  type AlignmentGuide,
  type Bounds,
} from './snapping'

const box = (x: number, y: number, width: number, height: number) =>
  boundsFrom(x, y, x + width, y + height)

const shape = (
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0,
): RectangleShape => ({ id: `${x}-${y}`, x, y, width, height, rotation, cornerRadius: 0 })

describe('snapMove', () => {
  it('lines up an edge within 6 screen pixels and draws the guide at the landed position', () => {
    const snap = snapMove(box(104, 100, 40, 50), [box(100, 0, 40, 50)], 1)

    expect(snap.delta).toEqual({ x: -4, y: 0 })
    expect(snap.alignmentGuides).toContainEqual(
      expect.objectContaining({ axis: 'x', position: 100, start: 0, end: 150 }),
    )
  })

  it('scales the 6 pixel reach with zoom', () => {
    expect(snapMove(box(104, 100, 40, 50), [box(100, 0, 40, 50)], 2).delta.x).toBe(0)
    expect(snapMove(box(102.5, 100, 40, 50), [box(100, 0, 40, 50)], 2).delta.x).toBe(-2.5)
  })

  it('draws one guide through every shape that shares the edge', () => {
    const snap = snapMove(box(103, 100, 40, 50), [box(100, 0, 40, 50), box(100, 200, 60, 50)], 1)

    const guides = snap.alignmentGuides.filter(
      (guide) => guide.axis === 'x' && guide.position === 100,
    )
    expect(guides).toHaveLength(1)
    expect(guides[0]).toMatchObject({ start: 0, end: 250 })
    expect(guides[0]!.marks).toEqual(expect.arrayContaining([0, 50, 100, 150, 200, 250]))
  })

  it('snaps only the free direction when one direction is locked', () => {
    const snap = snapMove(box(104, 103, 40, 50), [box(100, 100, 40, 50)], 1, {
      x: true,
      y: false,
    })

    expect(snap.delta).toEqual({ x: -4, y: 0 })
  })

  it('still matches equal spacing between neighbouring shapes', () => {
    const snap = snapMove(box(302, 0, 100, 50), [box(0, 0, 100, 50), box(150, 0, 100, 50)], 1)

    expect(snap.delta.x).toBe(-2)
    expect(snap.spacingMarkers).toHaveLength(2)
  })

  it('does not repeat a gap measured across a shape in between', () => {
    const snap = snapMove(
      box(597, 0, 100, 50),
      [box(0, 0, 100, 50), box(150, 0, 100, 50), box(300, 0, 100, 50)],
      1,
    )

    expect(snap.delta.x).toBe(0)
    expect(snap.spacingMarkers).toEqual([])
  })

  it('does not centre a shape between two shapes that have another one between them', () => {
    const snap = snapMove(
      box(167, 0, 60, 50),
      [box(0, 0, 100, 50), box(140, 0, 20, 50), box(300, 0, 100, 50)],
      1,
    )

    expect(snap.delta.x).toBe(0)
    expect(snap.spacingMarkers).toEqual([])
  })
})

describe('snapReferences', () => {
  it('keeps only shapes inside the visible area', () => {
    const view = boundsFrom(0, 0, 800, 600)
    const references = snapReferences(
      [shape(10, 10, 50, 50), shape(790, 590, 50, 50), shape(900, 10, 50, 50)],
      view,
    )

    expect(references).toEqual([box(10, 10, 50, 50), box(790, 590, 50, 50)])
  })
})

describe('snapPoint', () => {
  it('moves a corner onto a nearby edge and draws the guide from the snapped corner', () => {
    const snap = snapPoint({ x: 197, y: 160 }, [box(200, 0, 100, 50)], 1)

    expect(snap.point).toEqual({ x: 200, y: 160 })
    expect(snap.alignmentGuides).toEqual([
      { axis: 'x', position: 200, start: 0, end: 160, marks: [0, 50, 160] },
    ])
  })

  it('centres a new shape on a nearby shape when the centre is the closer match', () => {
    const snap = snapPoint({ x: 96, y: 300 }, [box(30, 0, 40, 40)], 1, { x: 0, y: 260 })

    expect(snap.point.x).toBe(100)
  })
})

describe('snapScaledCorner', () => {
  it('keeps the proportions while one direction lines up', () => {
    const original = shape(0, 0, 100, 50)
    const constrained = resizeFromCorner(original, 'southeast', { x: 197, y: 99 }, true)
    const corner = {
      x: constrained.x + constrained.width,
      y: constrained.y + constrained.height,
    }

    const snap = snapScaledCorner(corner, { x: 0, y: 0 }, [box(200, 300, 50, 50)], 1)

    expect(snap.point.x).toBeCloseTo(200)
    expect(snap.point.y).toBeCloseTo(100)
    const resized = resizeFromCorner(original, 'southeast', snap.point, true)
    expect(resized.width).toBeCloseTo(200)
    expect(resized.height).toBeCloseTo(100)
  })
})

describe('snapResize', () => {
  it('snaps the dragged corner after it crosses the fixed corner under a locked ratio', () => {
    const snap = snapResize(
      shape(0, 0, 100, 50),
      'southeast',
      { x: -50, y: -25 },
      [box(-152, 300, 100, 50)],
      1,
      true,
    )

    expect(snap?.point.x).toBeCloseTo(-52)
    expect(snap?.point.y).toBeCloseTo(-26)
  })

  it('snaps a rotated shape under a locked ratio by its outer box, keeping the ratio', () => {
    const original = shape(0, 0, 100, 50, 30)
    const pointer = { x: 120, y: 70 }
    const right = visualBounds(resizeFromCorner(original, 'southeast', pointer, true)).right
    const references = [box(right + 4, 300, 100, 50)]

    const snap = snapResize(original, 'southeast', pointer, references, 1, true)!
    const resized = resizeFromCorner(original, 'southeast', snap.point, true)

    expect(visualBounds(resized).right).toBeCloseTo(right + 4, 6)
    expect(resized.width / resized.height).toBeCloseTo(2, 6)
    expect(resized.rotation).toBe(30)
    expect(snap.alignmentGuides.some((guide) => guide.axis === 'x')).toBe(true)
    const far = snapResize(original, 'southeast', pointer, [box(right + 40, 300, 10, 10)], 1, true)!
    expect(
      visualBounds(resizeFromCorner(original, 'southeast', far.point, true)).right,
    ).toBeCloseTo(right, 6)
  })
})

describe('snapNewShapeCorner', () => {
  it('keeps a square square while its side lines up', () => {
    const corner = snapNewShapeCorner(
      { x: 0, y: 0 },
      { x: 97, y: 90 },
      [box(100, 300, 50, 50)],
      1,
      {
        square: true,
        fromCenter: false,
      },
    )

    expect(corner.x).toBeCloseTo(100)
    expect(corner.y).toBeCloseTo(100)
  })
})

describe('snapResizeHandlePoint', () => {
  it('moves an edge handle along the edge direction only', () => {
    const snap = snapResizeHandlePoint(
      { x: 197, y: 25 },
      shape(0, 0, 197, 50),
      'east',
      [box(200, 300, 50, 50)],
      1,
    )

    expect(snap.point).toEqual({ x: 200, y: 25 })
    expect(snap.alignmentGuides.map((guide) => guide.axis)).toEqual(['x'])
  })
})

describe('alignmentGuidesAt', () => {
  it('draws nothing when no edge or centre matches exactly', () => {
    expect(alignmentGuidesAt(box(101, 100, 40, 50), [box(100, 0, 40, 50)])).toEqual([])
  })

  it('uses the outer box of a rotated shape', () => {
    const rotated = visualBounds(shape(0, 0, 100, 100, 45))
    const guides = alignmentGuidesAt(rotated, [box(rotated.left, 300, 10, 10)])

    expect(guides.map((guide) => guide.position)).toContain(rotated.left)
  })
})

const diamond = (
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0,
  cornerRadius = 8,
): DiamondShape => ({ ...shape(x, y, width, height, rotation), cornerRadius, kind: 'diamond' })

function drawnBounds(drawn: RectangleShape): Bounds {
  const tokens = diamondPath(drawn).split(' ')
  const center = { x: drawn.x + drawn.width / 2, y: drawn.y + drawn.height / 2 }
  const points: Point[] = []
  let current: Point = { x: 0, y: 0 }
  for (let index = 0; index < tokens.length; index++) {
    const command = tokens[index]
    const read = (offset: number) => Number(tokens[index + offset])
    if (command === 'M' || command === 'L') {
      current = { x: read(1), y: read(2) }
      points.push(current)
    } else if (command === 'Q') {
      const control = { x: read(1), y: read(2) }
      const end = { x: read(3), y: read(4) }
      for (let step = 0; step <= 2000; step++) {
        const t = step / 2000
        points.push({
          x: (1 - t) ** 2 * current.x + 2 * (1 - t) * t * control.x + t ** 2 * end.x,
          y: (1 - t) ** 2 * current.y + 2 * (1 - t) * t * control.y + t ** 2 * end.y,
        })
      }
      current = end
    }
  }
  const turned = points.map((point) => rotatePoint(point, center, drawn.rotation))
  return boundsFrom(
    Math.min(...turned.map((point) => point.x)),
    Math.min(...turned.map((point) => point.y)),
    Math.max(...turned.map((point) => point.x)),
    Math.max(...turned.map((point) => point.y)),
  )
}

function expectBounds(actual: Bounds, expected: Bounds, digits = 6) {
  expect(actual.left).toBeCloseTo(expected.left, digits)
  expect(actual.top).toBeCloseTo(expected.top, digits)
  expect(actual.right).toBeCloseTo(expected.right, digits)
  expect(actual.bottom).toBeCloseTo(expected.bottom, digits)
}

const guidePositions = (guides: AlignmentGuide[], axis: 'x' | 'y') =>
  guides.flatMap((guide) => (guide.axis === axis ? [guide.position] : []))

describe('rounded diamond outline', () => {
  it('measures a diamond by the tips it draws, not by its box', () => {
    const drawn = diamond(10, 20, 60, 40)

    expectBounds(visualBounds(drawn), drawnBounds(drawn))
    expect(visualBounds(drawn).left).toBeGreaterThan(10.5)
    expectBounds(visualBounds(diamond(10, 20, 6, 4)), drawnBounds(diamond(10, 20, 6, 4)))
  })

  it('measures a turned diamond by its turned outline', () => {
    const drawn = diamond(10, 20, 60, 40, 30, 12)

    expectBounds(visualBounds(drawn), drawnBounds(drawn), 4)
  })

  it('keeps rectangles, rounded rectangles and ellipses on their box', () => {
    const rounded = { ...shape(10, 20, 60, 40), cornerRadius: 12 }
    const ellipse: EllipseShape = { ...shape(10, 20, 60, 40), kind: 'ellipse' }

    expect(visualBounds(rounded)).toEqual(box(10, 20, 60, 40))
    expect(visualBounds(ellipse)).toEqual(box(10, 20, 60, 40))
  })

  it('moves a diamond until its tip touches the edge it snaps to', () => {
    const moving = diamond(-2, 50, 60, 40)
    const snap = snapMove(visualBounds(moving), [box(0, 0, 300, 200)], 2)
    const landed = drawnBounds({
      ...moving,
      x: moving.x + snap.delta.x,
      y: moving.y + snap.delta.y,
    })

    expect(landed.left).toBeCloseTo(0, 6)
    expect(guidePositions(snap.alignmentGuides, 'x')).toContain(landed.left)
  })

  it('lines another shape up with a diamond tip', () => {
    const tips = drawnBounds(diamond(0, 0, 60, 40))
    const view = box(-1000, -1000, 2000, 2000)
    const snap = snapMove(
      box(tips.right + 3, 100, 20, 20),
      snapReferences([diamond(0, 0, 60, 40)], view),
      1,
    )

    expect(snap.delta.x).toBeCloseTo(-3, 6)
  })

  it('draws a diamond whose tips touch the shape it was drawn inside', () => {
    const outer = box(0, 0, 300, 200)
    const drawn = snapNewShape({ x: 0, y: 0 }, { x: 299, y: 197 }, [outer], 1, {
      square: false,
      fromCenter: false,
      shape: diamond(0, 0, 0, 0),
    })
    const created = diamondFromPoints(drawn.start, drawn.end, 'new')

    expectBounds(drawnBounds(created), outer)
    const guides = alignmentGuidesAt(visualBounds(created), [outer])
    for (const [axis, position] of [
      ['x', 0],
      ['x', 300],
      ['y', 0],
      ['y', 200],
    ] as const)
      expect(guidePositions(guides, axis).some((at) => Math.abs(at - position) < 1e-9)).toBe(true)
  })

  it('draws a square diamond or one from its centre up to the tip', () => {
    const square = snapNewShape({ x: 0, y: 0 }, { x: 101, y: 90 }, [box(100, 300, 50, 50)], 2, {
      square: true,
      fromCenter: false,
      shape: diamond(0, 0, 0, 0),
    })
    const squared = diamondFromPoints(square.start, square.end, 'new', true)
    expect(drawnBounds(squared).right).toBeCloseTo(100, 6)
    expect(squared.width).toBeCloseTo(squared.height, 6)

    const centred = snapNewShape({ x: 50, y: 50 }, { x: 102, y: 70 }, [box(100, 300, 50, 50)], 2, {
      square: false,
      fromCenter: true,
      shape: diamond(0, 0, 0, 0),
    })
    expect(centred.start).toEqual({ x: 50, y: 50 })
    const mirrored = { x: 100 - centred.end.x, y: 100 - centred.end.y }
    expect(drawnBounds(diamondFromPoints(mirrored, centred.end, 'new')).right).toBeCloseTo(100, 6)
  })

  it('resizes a diamond until its tip touches the edge, from a corner or a side', () => {
    const original = diamond(0, 0, 100, 60)
    const references = [box(200, 300, 50, 50)]
    const corner = snapResize(original, 'southeast', { x: 199, y: 60 }, references, 1, false)!
    const side = snapResize(original, 'east', { x: 199, y: 30 }, references, 1, false)!
    const locked = snapResize(original, 'southeast', { x: 199, y: 119 }, references, 1, true)!

    expect(
      drawnBounds(resizeFromCorner(original, 'southeast', corner.point, false)).right,
    ).toBeCloseTo(200, 6)
    expect(drawnBounds(resizeFromEdge(original, 'east', side.point, false)).right).toBeCloseTo(
      200,
      6,
    )
    const scaled = resizeFromCorner(original, 'southeast', locked.point, true)
    expect(drawnBounds(scaled).right).toBeCloseTo(200, 6)
    expect(scaled.width / scaled.height).toBeCloseTo(100 / 60, 6)
    for (const snap of [corner, side, locked])
      expect(guidePositions(snap.alignmentGuides, 'x')).toEqual([200])
  })
})
