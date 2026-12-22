import { describe, expect, it } from 'vitest'

import { routeLine } from './binding'
import { nearestEndSnap, placeLineEnd } from './end-snapping'
import type { DiamondShape, EllipseShape, LineShape, RectangleShape } from './scene'
import { boundsFrom } from './snapping'

const box = (id: string, x: number, y: number, width = 100, height = 50): RectangleShape => ({
  id,
  x,
  y,
  width,
  height,
  rotation: 0,
  cornerRadius: 0,
})

const line = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
): LineShape => ({ id, kind: 'line', start, end })

function close(point: { x: number; y: number } | undefined, x: number, y: number) {
  expect(point?.x).toBeCloseTo(x, 6)
  expect(point?.y).toBeCloseTo(y, 6)
}

describe('snapping a line end to the spots of a shape', () => {
  const a = box('a', 0, 0)

  it('snaps to every corner, every side middle and the centre', () => {
    const spot = (x: number, y: number) => nearestEndSnap([a], { x, y }, 1)
    expect(spot(97, 3)).toMatchObject({ kind: 'corner', id: 'a', at: [1, 0] })
    close(spot(97, 3)?.point, 100, 0)
    for (const [x, y, at] of [
      [50, -4, [0.5, 0]],
      [104, 25, [1, 0.5]],
      [50, 46, [0.5, 1]],
      [-3, 28, [0, 0.5]],
    ] as const) {
      expect(spot(x, y)).toMatchObject({ kind: 'middle', at })
    }
    expect(spot(53, 22)).toMatchObject({ kind: 'center', at: [0.5, 0.5] })
    close(spot(53, 22)?.point, 50, 25)
  })

  it('reaches about 8 screen pixels at 50%, 100% and 200% zoom', () => {
    expect(nearestEndSnap([a], { x: -7.5, y: 25 }, 1)?.kind).toBe('middle')
    expect(nearestEndSnap([a], { x: -8.5, y: 25 }, 1)).toBeUndefined()
    expect(nearestEndSnap([a], { x: -3.9, y: 25 }, 2)?.kind).toBe('middle')
    expect(nearestEndSnap([a], { x: -4.1, y: 25 }, 2)).toBeUndefined()
    expect(nearestEndSnap([a], { x: -15.5, y: 25 }, 0.5)?.kind).toBe('middle')
    expect(nearestEndSnap([a], { x: -16.5, y: 25 }, 0.5)).toBeUndefined()
  })

  it('puts a rounded corner spot on the drawn curve, not on the box corner', () => {
    const rounded = { ...box('r', 0, 0, 100, 100), cornerRadius: 20 }
    const corner = nearestEndSnap([rounded], { x: 6, y: 6 }, 1)
    expect(corner?.kind).toBe('corner')
    const inset = 20 - 20 / Math.SQRT2
    close(corner?.point, inset, inset)
  })

  it('uses the tips and edge middles of a diamond and has no corners on an ellipse', () => {
    const diamond: DiamondShape = { ...box('d', 0, 0, 100, 100), kind: 'diamond' }
    expect(nearestEndSnap([diamond], { x: 52, y: 2 }, 1)).toMatchObject({ kind: 'corner' })
    close(nearestEndSnap([diamond], { x: 52, y: 2 }, 1)?.point, 50, 0)
    expect(nearestEndSnap([diamond], { x: 77, y: 27 }, 1)).toMatchObject({
      kind: 'middle',
      at: [0.75, 0.25],
    })
    const ellipse: EllipseShape = { ...box('e', 0, 0, 100, 50), kind: 'ellipse' }
    expect(nearestEndSnap([ellipse], { x: 2, y: 2 }, 1)).toBeUndefined()
    expect(nearestEndSnap([ellipse], { x: 98, y: 23 }, 1)).toMatchObject({ kind: 'middle' })
  })

  it('puts a rounded diamond tip spot on the drawn tip', () => {
    const diamond: DiamondShape = { ...box('d', 0, 0, 100, 100), kind: 'diamond', cornerRadius: 20 }
    const offset = 20 / Math.hypot(50, 50)
    const tip = 50 - (0.5 * 50 + 0.5 * 50 * (1 - offset))
    close(nearestEndSnap([diamond], { x: 50, y: 4 }, 1)?.point, 50, tip)
  })

  it('follows a rotated shape', () => {
    const turned = { ...box('t', 0, 0, 100, 20), rotation: 90 }
    close(nearestEndSnap([turned], { x: 51, y: 59 }, 1)?.point, 50, 60)
  })
})

describe('snapping a line end to other lines', () => {
  const other = line('l', { x: 0, y: 200 }, { x: 100, y: 200 })

  it('snaps to their ends and middles, never to the line being drawn', () => {
    expect(nearestEndSnap([other], { x: 103, y: 203 }, 1)).toMatchObject({
      kind: 'line-end',
      id: 'l',
    })
    close(nearestEndSnap([other], { x: 103, y: 203 }, 1)?.point, 100, 200)
    expect(nearestEndSnap([other], { x: 51, y: 198 }, 1)?.kind).toBe('line-middle')
    expect(nearestEndSnap([other], { x: 51, y: 198 }, 1, ['l'])).toBeUndefined()
  })

  it('skips ends attached to a shape, so a second arrow still attaches to that shape', () => {
    const target = box('b', 300, 0)
    const first: LineShape = {
      ...line('first', { x: 0, y: 25 }, { x: 350, y: 25 }),
      endBinding: { id: 'b', at: [0.5, 0.5] },
    }
    const placed = placeLineEnd([target, first], { x: 351, y: 26 }, 1)
    expect(placed.binding).toEqual({ id: 'b', at: [0.5, 0.5] })
    expect(placed.snap?.kind).toBe('center')
  })

  it('prefers the shape spot when a free line end sits on it', () => {
    const target = box('b', 300, 0)
    const loose = line('loose', { x: 0, y: 25 }, { x: 350, y: 25 })
    expect(placeLineEnd([target, loose], { x: 350, y: 25 }, 1).binding).toEqual({
      id: 'b',
      at: [0.5, 0.5],
    })
  })

  it('lets a shape spot win over a free line end that is a few pixels closer', () => {
    const target = box('b', 300, 0)
    const loose = line('loose', { x: 0, y: 60 }, { x: 353, y: 25 })
    const placed = placeLineEnd([target, loose], { x: 354, y: 25 }, 1)
    expect(placed.binding).toEqual({ id: 'b', at: [0.5, 0.5] })
    expect(placed.snap?.kind).toBe('center')
  })

  it('uses the middle of the drawn curve of a bent line', () => {
    const bent = { ...other, curve: { x: 50, y: 100 } }
    close(nearestEndSnap([bent], { x: 50, y: 152 }, 1)?.point, 50, 150)
  })
})

describe('placing a line end near a shape', () => {
  const a = box('a', 0, 0)

  it('attaches at a snapped spot and remembers it', () => {
    const placed = placeLineEnd([a], { x: -3, y: 26 }, 1)
    expect(placed.binding).toEqual({ id: 'a', at: [0, 0.5] })
    expect(placed.snap?.kind).toBe('middle')
  })

  it('keeps an end dropped well inside a shape where it was dropped', () => {
    const placed = placeLineEnd([a], { x: 30, y: 20 }, 1)
    expect(placed.binding).toEqual({ id: 'a', at: [0.3, 0.4] })
    close(placed.point, 30, 20)
  })

  it('attaches near an edge where the line from the centre to the pointer meets the border', () => {
    const placed = placeLineEnd([a], { x: 30, y: -5 }, 1)
    expect(placed.binding?.id).toBe('a')
    expect(placed.binding?.at?.[0]).toBeCloseTo(1 / 3, 9)
    expect(placed.binding?.at?.[1]).toBe(0)
    expect(placed.snap).toBeUndefined()
    const routed = routeLine(
      { ...line('x', { x: -200, y: 25 }, placed.point), endBinding: placed.binding },
      () => a,
    )
    close(routed.end, 100 / 3 - 2 / 3, -1)
  })

  it('with Shift, attaches at the border without jumping to a spot', () => {
    const placed = placeLineEnd([a], { x: -3, y: 26 }, 1, { straight: true })
    expect(placed.snap).toBeUndefined()
    close(placed.point, -3, 26)
    expect(placed.binding?.id).toBe('a')
    expect(placed.binding?.at?.[0]).toBe(0)
  })

  it('with Shift, lands the attached end on its 15 degree step, at the outer edge of the border', () => {
    const target = box('b', 300, -100, 100, 300)
    const from = { x: 0, y: 0 }
    const step = Math.tan((15 * Math.PI) / 180)
    const pointer = { x: 296, y: 296 * step }
    const placed = placeLineEnd([target], pointer, 1, { straight: true, from })
    const routed = routeLine(
      { ...line('x', from, placed.point), endBinding: placed.binding },
      () => target,
    )

    close(routed.end, 299, 299 * step)
    expect(Math.atan2(routed.end.y, routed.end.x)).toBeCloseTo((15 * Math.PI) / 180, 9)
  })

  it('lines a free end up with the given guides, but not with Shift held', () => {
    const references = [boundsFrom(0, 0, 100, 50)]
    const placed = placeLineEnd([], { x: 203, y: 48 }, 1, { references })
    close(placed.point, 203, 50)
    expect(placed.guides?.length).toBeGreaterThan(0)
    expect(placeLineEnd([], { x: 203, y: 48 }, 1, { references, straight: true })).toEqual({
      point: { x: 203, y: 48 },
    })
  })

  it('stays free away from shapes, and skips the excluded shape and line', () => {
    expect(placeLineEnd([a], { x: 300, y: 300 }, 1)).toEqual({ point: { x: 300, y: 300 } })
    expect(placeLineEnd([a], { x: 30, y: 20 }, 1, { excluded: ['a'] }).binding).toBeUndefined()
  })
})

describe('where an end attached at a spot sits', () => {
  const a = box('a', 0, 0)
  const shapeOf = (id: string) => (id === 'a' ? a : undefined)
  const from = (end: { x: number; y: number }, at?: [number, number]): LineShape => ({
    ...line('x', { x: -200, y: 25 }, end),
    kind: 'arrow',
    endBinding: at ? { id: 'a', at } : { id: 'a' },
  })

  it('touches the outer edge of the border at a side middle, so the arrowhead is not under it', () => {
    close(routeLine(from({ x: 0, y: 0 }, [0, 0.5]), shapeOf).end, -1, 25)
  })

  it('sits exactly where it was dropped inside, and moves with the shape', () => {
    close(routeLine(from({ x: 0, y: 0 }, [0.3, 0.4]), shapeOf).end, 30, 20)
    const moved = { ...a, x: 100, y: 10 }
    close(routeLine(from({ x: 0, y: 0 }, [0.3, 0.4]), () => moved).end, 130, 30)
    close(routeLine(from({ x: 0, y: 0 }, [0.5, 0.5]), () => moved).end, 150, 35)
  })

  it('puts a free outline end on the outer edge of the border too', () => {
    close(routeLine(from({ x: 0, y: 0 }), shapeOf).end, -1, 25)
  })

  it('ignores a stored spot outside the shape and aims at the other end instead', () => {
    const routed = routeLine(
      {
        ...line('x', { x: 0, y: 0 }, { x: 0, y: 0 }),
        startBinding: { id: 'a', at: [1e300, 0] },
        endBinding: { id: 'b', at: [-1, 0.5] },
      },
      (id) => [a, box('b', 300, 0)].find((shape) => shape.id === id),
    )
    close(routed.start, 101, 25)
    close(routed.end, 299, 25)
  })

  it('stays on a corner spot when the shape is resized', () => {
    const wide = { ...a, width: 300 }
    const routed = routeLine(from({ x: 0, y: 0 }, [1, 0]), () => wide)
    close(routed.end, 301, -1 / 6)
  })
})
