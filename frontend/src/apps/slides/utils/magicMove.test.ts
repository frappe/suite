import { describe, expect, it } from 'vitest'

import { matchElements } from './magicMove'

function box(id: string, left: number, extra: Record<string, unknown> = {}) {
  return { id, left, top: 100, width: 100, height: 100, ...extra }
}

function rect(id: string, left: number) {
  return box(id, left, { type: 'shape', shapeType: 'rectangle' })
}

function text(id: string, content: string, extra: Record<string, unknown> = {}) {
  return box(id, 100, { type: 'text', content, ...extra })
}

describe('which element moves into which', () => {
  it('pairs a copy with its source after its words were rewritten', () => {
    const pairs = matchElements(
      [text('a', '<p>Q3 plan</p>')],
      [text('b', '<p>Q4 plan</p>', { refId: 'a' })],
    )

    expect(pairs.get('a')).toBe('b')
  })

  it('pairs the same words across a restyle and a rewrap', () => {
    const pairs = matchElements(
      [text('a', '<p>Grow the team</p>')],
      [text('b', '<p><strong>Grow</strong> the</p><p><span style="color: red">team</span></p>')],
    )

    expect(pairs.get('a')).toBe('b')
  })

  it('does not pair different words, or blank text boxes', () => {
    const pairs = matchElements(
      [text('a', '<p>Revenue</p>'), text('c', '<p></p>')],
      [text('b', '<p>Costs</p>'), text('d', '<p>​</p>')],
    )

    expect(pairs.size).toBe(0)
  })

  it('pairs a shape only with the same kind of shape', () => {
    const pairs = matchElements(
      [rect('a', 100), box('c', 300, { type: 'shape', shapeType: 'oval' })],
      [box('b', 100, { type: 'shape', shapeType: 'oval' }), rect('d', 300)],
    )

    expect(pairs.get('a')).toBe('d')
    expect(pairs.get('c')).toBe('b')
  })

  // the second rectangle must not take the partner the first one is closer to
  it('pairs look-alikes with the nearest one, each used once', () => {
    const pairs = matchElements(
      [rect('left', 0), rect('right', 800)],
      [rect('right2', 700), rect('left2', 100)],
    )

    expect(pairs.get('left')).toBe('left2')
    expect(pairs.get('right')).toBe('right2')
  })

  it('pairs a picture with the same file, not another picture', () => {
    const pairs = matchElements(
      [box('a', 0, { type: 'image', src: '/cat.png' })],
      [
        box('b', 0, { type: 'image', src: '/dog.png' }),
        box('c', 500, { type: 'image', src: '/cat.png' }),
      ],
    )

    expect([...pairs]).toEqual([['a', 'c']])
  })

  // a shared origin wins over a look-alike, so a rewritten copy keeps its own source
  it('gives a source to its copy before a look-alike', () => {
    const pairs = matchElements(
      [text('a', '<p>Hello</p>')],
      [text('look', '<p>Hello</p>'), text('copy', '<p>Hi there</p>', { refId: 'a' })],
    )

    expect(pairs.get('a')).toBe('copy')
  })

  it('never pairs a table, nor elements of different types', () => {
    const table = { type: 'table', content: '<table></table>' }
    const pairs = matchElements(
      [box('t', 0, { ...table, refId: 'k' }), text('a', '<p>Hi</p>', { refId: 'x' })],
      [
        box('t2', 0, { ...table, refId: 'k' }),
        box('b', 0, { type: 'image', refId: 'x', src: '/a' }),
      ],
    )

    expect(pairs.size).toBe(0)
  })
})
