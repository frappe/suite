import { describe, expect, it } from 'vitest'

import { resizeFromCorner } from './rectangle-interactions'
import type { RectangleShape } from './scene'
import {
  alignmentGuidesAt,
  boundsFrom,
  snapMove,
  snapNewShapeCorner,
  snapPoint,
  snapReferences,
  snapResize,
  snapResizeHandlePoint,
  snapScaledCorner,
  visualBounds,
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

  it('leaves a rotated shape alone under a locked ratio', () => {
    expect(
      snapResize(shape(0, 0, 100, 50, 30), 'southeast', { x: 98, y: 49 }, [], 1, true),
    ).toBeUndefined()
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
