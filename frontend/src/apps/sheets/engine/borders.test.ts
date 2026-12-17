import { describe, expect, it } from 'vitest'

import { borderFrom, drawBorders, type Border, type BorderPreset } from './borders'
import { createFormatsEngine } from './formats'
import { createMergeEngine } from './merge'

const BLACK: Border = { style: 'thin', color: '#000000' }
const RED: Border = { style: 'dashed', color: '#ef4444' }

function sheet() {
  const formats = createFormatsEngine()
  const merge = createMergeEngine()
  const draw = (
    [r0, c0, r1, c1]: [number, number, number, number],
    preset: BorderPreset,
    border: Border,
  ) => drawBorders(formats, merge, 'Sheet1', { r0, c0, r1, c1 }, preset, border)
  return { formats, merge, draw }
}

describe('drawBorders', () => {
  it('puts the chosen line around the outside of a range', () => {
    const { formats, draw } = sheet()
    draw([0, 0, 1, 1], 'outside', RED)
    expect(formats.get('A1')).toEqual({ borderTop: RED, borderLeft: RED })
    expect(formats.get('B2')).toEqual({ borderBottom: RED, borderRight: RED })
  })

  it('keeps the lines inside a range when only its outline changes', () => {
    const { formats, draw } = sheet()
    draw([0, 0, 1, 1], 'all', BLACK)
    draw([0, 0, 1, 1], 'outside', RED)
    expect(formats.get('A1')).toEqual({
      borderTop: RED,
      borderLeft: RED,
      borderBottom: BLACK,
      borderRight: BLACK,
    })
  })

  it('replaces the line a neighbour already has on the same edge', () => {
    const { formats, draw } = sheet()
    draw([0, 1, 0, 1], 'all', BLACK)
    draw([0, 0, 0, 0], 'right', RED)
    expect(formats.get('B1')).toEqual({
      borderTop: BLACK,
      borderBottom: BLACK,
      borderLeft: RED,
      borderRight: BLACK,
    })
  })

  it('replaces the lines of every neighbour along a merged cell', () => {
    const { formats, merge, draw } = sheet()
    draw([1, 0, 1, 2], 'top', BLACK)
    merge.merge(0, 0, 0, 2)
    draw([0, 0, 0, 0], 'all', RED)
    expect(['A2', 'B2', 'C2'].map((id) => formats.get(id))).toEqual([
      { borderTop: RED },
      { borderTop: RED },
      { borderTop: RED },
    ])
  })

  it('changes only the chosen side of a merged cell whose whole range is selected', () => {
    const { formats, merge, draw } = sheet()
    draw([0, 0, 0, 2], 'all', BLACK)
    merge.merge(0, 0, 0, 2)
    draw([0, 0, 0, 2], 'left', RED)
    expect(formats.get('A1')).toMatchObject({ borderLeft: RED, borderRight: BLACK })
  })

  it('counts the far side of a merged cell as the outside of the range', () => {
    const { formats, merge, draw } = sheet()
    draw([0, 3, 0, 3], 'left', BLACK)
    merge.merge(0, 0, 0, 2)
    draw([0, 0, 2, 2], 'inner', RED)
    expect(formats.get('D1')).toEqual({ borderLeft: BLACK })
    expect(formats.get('A1')).toEqual({ borderBottom: RED })
  })

  it('replaces the line of a merged neighbour that ends on the same edge', () => {
    const { formats, merge, draw } = sheet()
    merge.merge(0, 0, 0, 2)
    draw([0, 0, 0, 0], 'all', BLACK)
    draw([0, 3, 0, 3], 'all', RED)
    expect(formats.get('A1')).toMatchObject({ borderLeft: BLACK, borderRight: RED })
  })

  it('leaves the line of a merged neighbour that runs past the range', () => {
    const { formats, merge, draw } = sheet()
    merge.merge(0, 0, 0, 2)
    draw([0, 0, 0, 0], 'bottom', BLACK)
    draw([1, 0, 1, 0], 'top', RED)
    expect(formats.get('A1')).toEqual({ borderBottom: BLACK })
  })

  it('adds no line to a neighbour without one', () => {
    const { formats, draw } = sheet()
    draw([0, 0, 0, 0], 'all', RED)
    expect(formats.get('B1')).toEqual({})
    expect(formats.get('A2')).toEqual({})
  })

  it('removes every line of the range', () => {
    const { formats, draw } = sheet()
    draw([0, 0, 0, 0], 'all', RED)
    draw([0, 0, 0, 0], 'none', RED)
    expect(Object.values(formats.get('A1')).filter(Boolean)).toEqual([])
  })
})

describe('borderFrom', () => {
  it('saves an automatic border with no colour, so it follows the theme', () => {
    const { formats, draw } = sheet()
    draw([0, 0, 0, 0], 'top', borderFrom('thin', ''))
    expect(formats.get('A1')).toEqual({ borderTop: { style: 'thin' } })
  })

  it('saves a picked colour as it is', () => {
    expect(borderFrom('dashed', '#ef4444')).toEqual(RED)
    expect(borderFrom('thin', '#000000')).toEqual(BLACK)
  })
})
