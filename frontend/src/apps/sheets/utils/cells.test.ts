import { describe, expect, it } from 'vitest'

import { cellId, parseCellId } from './cells'

describe('parseCellId', () => {
  it('reads back every id that cellId makes', () => {
    for (const [row, col] of [
      [0, 0],
      [9, 25],
      [99, 26],
      [49_999, 701],
      [1_048_575, 16_383],
    ] as const)
      expect(parseCellId(cellId(row, col))).toEqual({ row, col })
  })

  it('reads leading zeros and row 0 as the old parser did', () => {
    expect(parseCellId('A01')).toEqual({ row: 0, col: 0 })
    expect(parseCellId('B0')).toEqual({ row: -1, col: 1 })
  })

  it('refuses what is not a plain cell id', () => {
    for (const id of ['', 'A', '12', 'a1', 'A1B', 'A-1', 'A 1', '$A$1', 'Sheet1!A1', 'A1:B2'])
      expect(parseCellId(id)).toBeNull()
  })
})
