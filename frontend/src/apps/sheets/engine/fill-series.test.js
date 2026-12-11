import { describe, expect, it } from 'vitest'

import { cellId } from '../utils/cells.js'
import { ctrlFillMode, planFill } from './fill-series.js'

const from = (cells) => (r, c) => cells[cellId(r, c)] ?? ''

describe('planFill', () => {
  it('continues a numeric series downward', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 1, c1: 0 },
      { r0: 0, c0: 0, r1: 3, c1: 0 },
      from({ A1: '1', A2: '2' }),
    )
    expect(writes).toEqual({ A3: '3', A4: '4' })
  })

  it('copies instead in copy mode', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 1, c1: 0 },
      { r0: 0, c0: 0, r1: 3, c1: 0 },
      from({ A1: '1', A2: '2' }),
      'copy',
    )
    expect(writes).toEqual({ A3: '1', A4: '2' })
  })

  it('moves only real references in a formula (SHT-85)', () => {
    expect(
      planFill(
        { r0: 0, c0: 1, r1: 0, c1: 1 },
        { r0: 0, c0: 1, r1: 1, c1: 1 },
        from({ B1: '=A1&"Q1"' }),
      ),
    ).toEqual({ B2: '=A2&"Q1"' })
    expect(
      planFill(
        { r0: 0, c0: 1, r1: 0, c1: 1 },
        { r0: 0, c0: 1, r1: 0, c1: 2 },
        from({ B1: '=LOG10(A1)' }),
      ),
    ).toEqual({ C1: '=LOG10(B1)' })
    expect(
      planFill(
        { r0: 0, c0: 2, r1: 0, c1: 2 },
        { r0: 0, c0: 2, r1: 1, c1: 2 },
        from({ C1: '=ATAN2(A1,B1)' }),
      ),
    ).toEqual({ C2: '=ATAN2(A2,B2)' })
    expect(
      planFill(
        { r0: 4, c0: 1, r1: 4, c1: 1 },
        { r0: 4, c0: 1, r1: 5, c1: 1 },
        from({ B5: "='Q1 Data'!A5" }),
      ),
    ).toEqual({ B6: "='Q1 Data'!A6" })
  })

  it('shifts formula references by how far they moved', () => {
    const writes = planFill(
      { r0: 0, c0: 1, r1: 0, c1: 1 },
      { r0: 0, c0: 1, r1: 2, c1: 1 },
      from({ B1: '=A1*2' }),
    )
    expect(writes).toEqual({ B2: '=A2*2', B3: '=A3*2' })
  })

  it('turns refs dragged above row 1 into #REF!', () => {
    const writes = planFill(
      { r0: 2, c0: 1, r1: 2, c1: 1 },
      { r0: 0, c0: 1, r1: 2, c1: 1 },
      from({ B3: '=B2*2' }),
    )
    expect(writes).toEqual({ B2: '=B1*2', B1: '=#REF!*2' })
  })

  it('turns refs dragged left of column A into #REF!', () => {
    const writes = planFill(
      { r0: 0, c0: 2, r1: 0, c1: 2 },
      { r0: 0, c0: 0, r1: 0, c1: 2 },
      from({ C1: '=B1+$B1' }),
    )
    expect(writes).toEqual({ B1: '=A1+$B1', A1: '=#REF!+$B1' })
  })

  it('fills upward', () => {
    const writes = planFill(
      { r0: 2, c0: 0, r1: 2, c1: 0 },
      { r0: 0, c0: 0, r1: 2, c1: 0 },
      from({ A3: 'x' }),
    )
    expect(writes).toEqual({ A1: 'x', A2: 'x' })
  })

  it('continues a numeric series upward, nearest value next to the source', () => {
    const writes = planFill(
      { r0: 2, c0: 0, r1: 3, c1: 0 },
      { r0: 0, c0: 0, r1: 3, c1: 0 },
      from({ A3: '1', A4: '2' }),
    )
    expect(writes).toEqual({ A2: '0', A1: '-1' })
  })

  it('keeps the cycle order when copying a two-row source upward', () => {
    const writes = planFill(
      { r0: 2, c0: 0, r1: 3, c1: 0 },
      { r0: 0, c0: 0, r1: 3, c1: 0 },
      from({ A3: 'a', A4: 'b' }),
      'copy',
    )
    expect(writes).toEqual({ A1: 'a', A2: 'b' })
  })

  it('shifts each formula from its own source row when filling upward', () => {
    const writes = planFill(
      { r0: 2, c0: 0, r1: 3, c1: 0 },
      { r0: 0, c0: 0, r1: 3, c1: 0 },
      from({ A3: '=B3', A4: '=C4' }),
    )
    expect(writes).toEqual({ A1: '=B1', A2: '=C2' })
  })

  it('continues a numeric series leftward, nearest value next to the source', () => {
    const writes = planFill(
      { r0: 0, c0: 2, r1: 0, c1: 3 },
      { r0: 0, c0: 0, r1: 0, c1: 3 },
      from({ C1: '1', D1: '2' }),
    )
    expect(writes).toEqual({ B1: '0', A1: '-1' })
  })

  it('keeps the cycle order when copying a two-column source leftward', () => {
    const writes = planFill(
      { r0: 0, c0: 2, r1: 0, c1: 3 },
      { r0: 0, c0: 0, r1: 0, c1: 3 },
      from({ C1: 'a', D1: 'b' }),
      'copy',
    )
    expect(writes).toEqual({ A1: 'a', B1: 'b' })
  })

  it('copies a single number on a plain drag', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 2, c1: 0 },
      from({ A1: '7' }),
    )
    expect(writes).toEqual({ A2: '7', A3: '7' })
  })

  it('counts a single number up by 1 when the series is forced', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 2, c1: 0 },
      from({ A1: '7' }),
      'series',
    )
    expect(writes).toEqual({ A2: '8', A3: '9' })
  })

  it('counts down going up, and across going right, when forced', () => {
    const up = planFill(
      { r0: 2, c0: 0, r1: 2, c1: 0 },
      { r0: 0, c0: 0, r1: 2, c1: 0 },
      from({ A3: '7' }),
      'series',
    )
    expect(up).toEqual({ A2: '6', A1: '5' })
    const right = planFill(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 0, c1: 2 },
      from({ A1: '7' }),
      'series',
    )
    expect(right).toEqual({ B1: '8', C1: '9' })
  })

  it('still copies forced text with no pattern', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 1, c1: 0 },
      from({ A1: 'hello' }),
      'series',
    )
    expect(writes).toEqual({ A2: 'hello' })
  })

  it('fills the whole block on a diagonal drag', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 1, c1: 1 },
      from({ A1: 'x' }),
    )
    expect(writes).toEqual({ A2: 'x', B1: 'x', B2: 'x' })
  })

  it('writes strings, and empty for blank source cells', () => {
    const writes = planFill(
      { r0: 0, c0: 0, r1: 0, c1: 1 },
      { r0: 0, c0: 0, r1: 1, c1: 1 },
      from({ A1: 'a' }),
    )
    expect(writes).toEqual({ A2: 'a', B2: '' })
  })
})

const down = (src, toRow, cells, mode) => planFill(src, { ...src, r1: toRow }, from(cells), mode)
const right = (src, toCol, cells, mode) => planFill(src, { ...src, c1: toCol }, from(cells), mode)
const A1 = { r0: 0, c0: 0, r1: 0, c1: 0 }

describe('planFill with two or more formulas (L-22)', () => {
  it('shifts each formula once going down', () => {
    expect(down({ r0: 0, c0: 0, r1: 1, c1: 0 }, 4, { A1: '=B1', A2: '=B2' })).toEqual({
      A3: '=B3',
      A4: '=B4',
      A5: '=B5',
    })
  })

  it('shifts each formula once going right', () => {
    expect(right({ r0: 0, c0: 0, r1: 0, c1: 1 }, 4, { A1: '=$Z1', B1: '=$Z2' })).toEqual({
      C1: '=$Z1',
      D1: '=$Z2',
      E1: '=$Z1',
    })
  })

  it('shifts formulas with operators and ranges once', () => {
    expect(down({ r0: 0, c0: 0, r1: 1, c1: 0 }, 3, { A1: '=B1*2', A2: '=B2*2' })).toEqual({
      A3: '=B3*2',
      A4: '=B4*2',
    })
    expect(
      down({ r0: 0, c0: 0, r1: 1, c1: 0 }, 3, { A1: '=SUM(B1:B2)', A2: '=SUM(B2:B3)' }),
    ).toEqual({ A3: '=SUM(B3:B4)', A4: '=SUM(B4:B5)' })
  })
})

describe('planFill from one row down or one column right (L-23)', () => {
  it('copies each number of a number row down', () => {
    expect(down({ r0: 0, c0: 0, r1: 0, c1: 1 }, 2, { A1: '1', B1: '2' })).toEqual({
      A2: '1',
      B2: '2',
      A3: '1',
      B3: '2',
    })
  })

  it('counts each column up by 1 when forced', () => {
    expect(down({ r0: 0, c0: 0, r1: 0, c1: 1 }, 2, { A1: '5', B1: '9' }, 'series')).toEqual({
      A2: '6',
      B2: '10',
      A3: '7',
      B3: '11',
    })
  })

  it('copies each number of a number column right', () => {
    expect(right({ r0: 0, c0: 0, r1: 2, c1: 0 }, 2, { A1: '1', A2: '2', A3: '3' })).toEqual({
      B1: '1',
      C1: '1',
      B2: '2',
      C2: '2',
      B3: '3',
      C3: '3',
    })
  })

  it('steps each date of a row by a day', () => {
    expect(down({ r0: 0, c0: 0, r1: 0, c1: 1 }, 1, { A1: '1/31/2026', B1: '2/5/2026' })).toEqual({
      A2: '2/1/2026',
      B2: '2/6/2026',
    })
  })
})

describe('planFill from one text cell (L-24)', () => {
  it.each([
    ['Item 1', 'Item 2', 'Item 3'],
    ['Mon', 'Tue', 'Wed'],
    ['Monday', 'Tuesday', 'Wednesday'],
    ['January', 'February', 'March'],
    ['Jan', 'Feb', 'Mar'],
  ])('continues %s down and right', (first, second, third) => {
    expect(down(A1, 2, { A1: first })).toEqual({ A2: second, A3: third })
    expect(right(A1, 2, { A1: first })).toEqual({ B1: second, C1: third })
  })

  it('steps only the last number in the text', () => {
    expect(down(A1, 1, { A1: 'Room 4 seat 9' })).toEqual({ A2: 'Room 4 seat 10' })
  })

  it.each(['hello', 'a', '50%', '$1,000', '¥100', '(500)', '3/4/26', '4 Mar 2026'])(
    'still copies %s',
    (text) => {
      expect(down(A1, 2, { A1: text })).toEqual({ A2: text, A3: text })
    },
  )

  it('copies in copy mode', () => {
    expect(down(A1, 2, { A1: 'Item 1' }, 'copy')).toEqual({ A2: 'Item 1', A3: 'Item 1' })
  })
})

describe('planFill with numbers and text mixed', () => {
  it('counts the numbers and copies the text going right', () => {
    expect(right({ r0: 0, c0: 0, r1: 0, c1: 1 }, 5, { A1: '12', B1: 'sdfas' })).toEqual({
      C1: '13',
      D1: 'sdfas',
      E1: '14',
      F1: 'sdfas',
    })
  })

  it('counts the numbers and copies the text going down', () => {
    expect(down({ r0: 0, c0: 0, r1: 0, c1: 1 }, 2, { A1: '12', B1: 'sdfas' })).toEqual({
      A2: '13',
      B2: 'sdfas',
      A3: '14',
      B3: 'sdfas',
    })
    expect(down({ r0: 0, c0: 0, r1: 1, c1: 0 }, 5, { A1: '1', A2: 'x' })).toEqual({
      A3: '2',
      A4: 'x',
      A5: '3',
      A6: 'x',
    })
  })

  it('copies numbers that sit next to each other', () => {
    expect(right({ r0: 0, c0: 0, r1: 0, c1: 2 }, 5, { A1: '1', B1: '2', C1: 'x' })).toEqual({
      D1: '1',
      E1: '2',
      F1: 'x',
    })
  })

  it('treats a space-only cell as blank, not as 0', () => {
    expect(down({ r0: 0, c0: 0, r1: 0, c1: 1 }, 2, { A1: 'Name', B1: ' ' })).toEqual({
      A2: 'Name',
      B2: ' ',
      A3: 'Name',
      B3: ' ',
    })
  })

  it('copies a shown number or short date next to a number', () => {
    expect(down({ r0: 0, c0: 0, r1: 0, c1: 1 }, 1, { A1: '12', B1: '3/4/26' })).toEqual({
      A2: '12',
      B2: '3/4/26',
    })
  })

  it('counts down going left', () => {
    expect(
      planFill(
        { r0: 0, c0: 2, r1: 0, c1: 3 },
        { r0: 0, c0: 0, r1: 0, c1: 3 },
        from({ C1: '12', D1: 'sdfas' }),
      ),
    ).toEqual({ B1: 'sdfas', A1: '11' })
  })

  it('copies everything in copy mode', () => {
    expect(right({ r0: 0, c0: 0, r1: 0, c1: 1 }, 3, { A1: '12', B1: 'sdfas' }, 'copy')).toEqual({
      C1: '12',
      D1: 'sdfas',
    })
  })
})

describe('ctrlFillMode', () => {
  const ctrl = (src, total, cells) => ctrlFillMode(src, total, from(cells))
  it('counts when a plain drag would copy', () => {
    expect(ctrl(A1, { ...A1, r1: 2 }, { A1: '5' })).toBe('series')
    expect(ctrl({ ...A1, c1: 1 }, { r0: 0, c0: 0, r1: 2, c1: 1 }, { A1: '5', B1: '9' })).toBe(
      'series',
    )
  })

  it('copies when a plain drag would continue a series', () => {
    expect(ctrl(A1, { ...A1, r1: 2 }, { A1: 'Item 1' })).toBe('copy')
    expect(ctrl(A1, { ...A1, r1: 2 }, { A1: 'Mon' })).toBe('copy')
    expect(ctrl({ ...A1, r1: 1 }, { ...A1, r1: 3 }, { A1: '1', A2: '2' })).toBe('copy')
    expect(ctrl({ ...A1, c1: 1 }, { ...A1, c1: 5 }, { A1: '12', B1: 'sdfas' })).toBe('copy')
    expect(ctrl({ ...A1, c1: 1 }, { r0: 0, c0: 0, r1: 2, c1: 1 }, { A1: 'x', B1: '1' })).toBe(
      'copy',
    )
  })
})
