import { describe, expect, it } from 'vitest'

import { cellKey, parseCellId } from '../utils/cells.js'
import { createFormatsEngine } from './formats.js'

const WRAP = { textWrap: 'wrap' }

function used(...ids: string[]): Float64Array {
  const keys = ids.map((id) => {
    const p = parseCellId(id)
    return p ? cellKey(p.row, p.col) : -1
  })
  return Float64Array.from(keys.sort((a, b) => a - b))
}

describe('wrapped cells with text', () => {
  it('finds used cells wrapped by their own, their column or their row format', () => {
    const f = createFormatsEngine()
    f.set('A1', WRAP)
    f.set('A2', WRAP)
    f.setCol(2, WRAP)
    f.setRow(4, { wrapText: true })
    f.set('C3', { textWrap: 'overflow' })
    const ids = f.wrappedCells('Sheet1', used('A1', 'B1', 'C1', 'C3', 'C7', 'E5', 'Z9'))
    expect([...ids].sort()).toEqual(['A1', 'C1', 'C7', 'E5'])
  })

  it('finds nothing on a sheet without wrapped text', () => {
    const f = createFormatsEngine()
    f.set('A1', { bold: true })
    expect(f.wrappedCells('Sheet1', used('A1', 'B2'))).toEqual([])
    expect(f.wrappedCells('Other', used('A1'))).toEqual([])
  })

  it('gives the same list until the formats or the used cells change', () => {
    const f = createFormatsEngine()
    f.set('A1', WRAP)
    const keys = used('A1', 'B1')
    const first = f.wrappedCells('Sheet1', keys)
    expect(f.wrappedCells('Sheet1', keys)).toBe(first)
    f.set('B1', WRAP)
    expect([...f.wrappedCells('Sheet1', keys)].sort()).toEqual(['A1', 'B1'])
    expect(f.wrappedCells('Sheet1', used('B1'))).toEqual(['B1'])
  })

  it('follows a wrapped cell when a row is inserted above it', () => {
    const f = createFormatsEngine()
    f.set('A1', WRAP)
    const keys = used('A1', 'A2')
    expect(f.wrappedCells('Sheet1', keys)).toEqual(['A1'])
    f.insertRow(0)
    expect(f.wrappedCells('Sheet1', keys)).toEqual(['A2'])
  })

  it('follows a restore and a removed column format', () => {
    const f = createFormatsEngine()
    const keys = used('A1', 'B1')
    f.setCol(1, WRAP)
    expect(f.wrappedCells('Sheet1', keys)).toEqual(['B1'])
    f.clearColumns([1])
    expect(f.wrappedCells('Sheet1', keys)).toEqual([])
    f.restore({ Sheet1: { cells: { A1: WRAP }, cols: {}, rows: {} } })
    expect(f.wrappedCells('Sheet1', keys)).toEqual(['A1'])
  })

  it('follows formats loaded for the sheet', () => {
    const f = createFormatsEngine()
    const keys = used('A1', 'B1')
    expect(f.wrappedCells('Sheet1', keys)).toEqual([])
    f.load('Sheet1', { cells: { B1: WRAP }, cols: {}, rows: {} })
    expect(f.wrappedCells('Sheet1', keys)).toEqual(['B1'])
  })
})
