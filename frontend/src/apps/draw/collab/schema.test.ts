import { describe, expect, expectTypeOf, it } from 'vitest'
import * as Y from 'yjs'

import declared from '../../../../../suite/draw/content/schema.json'
import { convertLegacy } from './conversion'
import { drawFault } from './fault'
import { readScene, ROOT, SHAPE_FIELDS, writeChanges, writeScene, type ShapeField } from './scene'

const BOX = { id: 'box-1', x: 1, y: 2, width: 3, height: 4, rotation: 0, cornerRadius: 8 }
const ARROW = { id: 'a-1', kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 4, y: 4 } }

describe('the drawing schema the server checks pushes against', () => {
  it('declares every root and every field the canvas writes', () => {
    expectTypeOf<ShapeField>().toEqualTypeOf<(typeof SHAPE_FIELDS)[number]>()
    expect(Object.keys(declared.features).sort()).toEqual(
      [...Object.values(ROOT), ...SHAPE_FIELDS].sort(),
    )
  })
})

describe('a drawing the checker judges', () => {
  function withShape(fields: Record<string, unknown>) {
    const doc = new Y.Doc()
    const shape = new Y.Map<unknown>()
    for (const [key, value] of Object.entries(fields)) shape.set(key, value)
    doc.getMap(ROOT.rectangles).set('box-1', shape)
    return doc
  }

  it('passes a shape the canvas draws', () => {
    expect(
      drawFault(withShape({ x: 1, y: 2, width: 3, height: 4, rotation: 0, cornerRadius: 0 })),
    ).toBeNull()
  })

  it('faults a field the canvas does not know, a shape it cannot draw, and another root', () => {
    expect(drawFault(withShape({ ...BOX, onclick: 'x' }))).toMatch(/unknown key/)
    expect(drawFault(withShape({ x: 'left' }))).toMatch(/does not draw/)
    const other = new Y.Doc()
    other.getMap('slides').set('a', 1)
    expect(drawFault(other)).toMatch(/unknown root/)
  })

  function withLine(fields: Record<string, unknown>) {
    const doc = new Y.Doc()
    const line = new Y.Map<unknown>()
    const { id: _id, ...shape } = { ...ARROW, ...fields }
    for (const [key, value] of Object.entries(shape)) line.set(key, value)
    doc.getMap(ROOT.lines).set('a-1', line)
    return doc
  }

  it('passes an arrow attached to shapes, also one whose shape is gone', () => {
    expect(
      drawFault(withLine({ startBinding: { id: 'box-1' }, endBinding: { id: 'gone' } })),
    ).toBeNull()
  })

  it('faults an attachment that names no shape', () => {
    expect(drawFault(withLine({ startBinding: 'box-1' }))).toMatch(/does not draw/)
    expect(drawFault(withLine({ endBinding: { id: 7 } }))).toMatch(/does not draw/)
  })
})

describe('an older open tab that does not know arrow attachments', () => {
  const known = (shape: Record<string, unknown>) =>
    new Map(
      Object.entries(shape)
        .filter(([key]) => key !== 'id' && key !== 'startBinding' && key !== 'endBinding')
        .map(([key, value]) => [key, JSON.stringify(value)]),
    )

  it('moves the arrow without stripping its attachment', () => {
    const doc = new Y.Doc()
    const attached = { ...ARROW, startBinding: { id: 'box-1' } }
    writeScene(doc, { rectangles: [BOX], lines: [attached] })
    const moved = { ...attached, end: { x: 9, y: 9 } }
    writeChanges(
      doc,
      new Map([['a-1', { root: ROOT.lines, fields: known(attached) }]]),
      new Map([['a-1', { root: ROOT.lines, fields: known(moved) }]]),
    )
    expect(readScene(doc).lines).toEqual([moved])
  })
})

describe('converting an old drawing', () => {
  function converted(scene: unknown) {
    const answer = convertLegacy({ scene }, 4 * 2 ** 20)
    if (answer.kind !== 'converted') return answer
    const doc = new Y.Doc()
    Y.applyUpdate(doc, answer.state)
    return readScene(doc)
  }

  it('keeps every shape and field under its id', () => {
    const arrow = {
      id: 'a-1',
      kind: 'arrow',
      start: { x: 0, y: 0 },
      end: { x: 4, y: 4 },
      stroke: null,
    }
    expect(converted({ rectangles: [BOX], lines: [arrow] })).toEqual({
      rectangles: [{ ...BOX, order: 2 }],
      lines: [{ ...arrow, order: 1 }],
    })
  })

  it('keeps the old stacking of shapes that shared a layer, whatever their ids', () => {
    const scene = converted({
      rectangles: [
        { ...BOX, id: 'z-under' },
        { ...BOX, id: 'a-over' },
      ],
      lines: [],
    })
    expect('rectangles' in scene ? scene.rectangles.map(({ id }) => id) : []).toEqual([
      'z-under',
      'a-over',
    ])
  })

  it('gives a shape whose id cannot be a key a new one, keeping the shape', () => {
    const scene = converted({ rectangles: [{ ...BOX, id: 'has space' }], lines: [] })
    expect(scene).toMatchObject({ rectangles: [{ ...BOX, id: 'shape-0' }] })
  })

  it('refuses a scene the canvas cannot draw, and one past the size limit', () => {
    expect(convertLegacy({ scene: { rectangles: [{ id: 'x' }], lines: [] } }, 4 * 2 ** 20)).toEqual(
      {
        kind: 'failed',
        reason: 'check',
        detail: 'scene',
      },
    )
    expect(convertLegacy({ scene: null }, 4 * 2 ** 20)).toEqual({
      kind: 'failed',
      reason: 'check',
      detail: 'scene',
    })
    expect(convertLegacy({ scene: { rectangles: [BOX], lines: [] } }, 10)).toEqual({
      kind: 'failed',
      reason: 'too_large',
    })
  })
})
