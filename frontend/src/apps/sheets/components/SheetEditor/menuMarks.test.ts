import { describe, expect, it } from 'vitest'

import { FONT_FAMILY_STACK } from '../../utils/font-stacks.js'
import { MARK_CELL_LIMIT, menuMarks, NO_MARKS, numberFormatMark } from './menuMarks'

const drawn = (aligns: Record<string, string>) => (id: string) => aligns[id] ?? 'left'

describe('menuMarks', () => {
  it('marks what a cell with no format looks like', () => {
    expect(menuMarks(['A1'], () => ({}), drawn({}))).toEqual({
      align: 'left',
      valign: 'middle',
      wrap: 'overflow',
      fontFamily: FONT_FAMILY_STACK.inter,
      fontSize: 13,
    })
  })

  it('marks Right on a number drawn on the right', () => {
    expect(menuMarks(['A1'], () => ({}), drawn({ A1: 'right' })).align).toBe('right')
  })

  it('marks the format the cells share', () => {
    const fmt = { valign: 'top', textWrap: 'clip', fontSize: 18 }
    const marks = menuMarks(['A1', 'A2'], () => fmt, drawn({ A1: 'center', A2: 'center' }))
    expect(marks).toMatchObject({ align: 'center', valign: 'top', wrap: 'clip', fontSize: 18 })
  })

  it('marks nothing for a setting the cells differ on', () => {
    const fmts = new Map([
      [
        'A1',
        { valign: 'top', textWrap: 'wrap', fontSize: 10, fontFamily: FONT_FAMILY_STACK.serif },
      ],
    ])
    const marks = menuMarks(['A1', 'A2'], (id) => fmts.get(id) ?? {}, drawn({ A2: 'right' }))
    expect(marks).toEqual(NO_MARKS)
  })

  it('treats Inter picked from the menu as the default font', () => {
    const fmts = new Map([['A1', { fontFamily: FONT_FAMILY_STACK.inter }]])
    expect(menuMarks(['A1', 'A2'], (id) => fmts.get(id) ?? {}, drawn({})).fontFamily).toBe(
      FONT_FAMILY_STACK.inter,
    )
  })

  it('marks nothing past the cell limit', () => {
    const ids = Array.from({ length: MARK_CELL_LIMIT + 1 }, (_, i) => `A${i + 1}`)
    expect(menuMarks(ids, () => ({}), drawn({}))).toEqual(NO_MARKS)
  })
})

describe('numberFormatMark', () => {
  it('marks General on plain cells', () => {
    expect(numberFormatMark(['A1', 'A2'], () => undefined, {})).toBe('')
  })

  it('reads a typed format from IronCalc when the cell has none of its own', () => {
    expect(numberFormatMark(['A1'], () => undefined, { A1: '0.00%' })).toBe('percentage')
  })

  it('marks nothing when the cells differ', () => {
    const own = new Map([['A1', 'percentage']])
    expect(numberFormatMark(['A1', 'A2'], (id) => own.get(id), {})).toBeNull()
  })
})
