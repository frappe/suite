import { expect, it } from 'vitest'

import { linesToHide, selectedLines } from './selected-lines.js'

const rows = { r0: 1, r1: 3, c0: 0, c1: 25, mode: 'row' } as const

it('takes every selected row when the clicked row is one of them', () => {
  expect(selectedLines('row', rows, 2)).toEqual({ start: 1, count: 3 })
})

it('takes only the clicked row when it is outside the selection', () => {
  expect(selectedLines('row', rows, 7)).toEqual({ start: 7, count: 1 })
})

it('takes one column, not all of them, when whole rows are selected', () => {
  expect(selectedLines('col', rows, 4)).toEqual({ start: 4, count: 1 })
})

it('takes the rows and columns of a selected block of cells', () => {
  const block = { r0: 1, r1: 3, c0: 2, c1: 5, mode: 'cell' } as const
  expect(selectedLines('row', block, 1)).toEqual({ start: 1, count: 3 })
  expect(selectedLines('col', block, 3)).toEqual({ start: 2, count: 4 })
})

it('hides only the clicked row or column when the whole sheet is selected', () => {
  const all = { r0: 0, r1: 999, c0: 0, c1: 25, mode: 'all' } as const
  expect(linesToHide('row', all, 4)).toEqual([4])
  expect(linesToHide('col', all, 2)).toEqual([2])
})

it('hides every selected row when the clicked row is one of them', () => {
  expect(linesToHide('row', rows, 2)).toEqual([1, 2, 3])
})
