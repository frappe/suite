import { describe, expect, it } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import {
  COL_HEADER_H,
  DEFAULT_COL_W,
  DEFAULT_FONT_SIZE,
  DEFAULT_ROW_H,
  ROW_HEADER_W,
} from './constants.js'
import { createGeometry } from './geometry.js'

describe('default cell size', () => {
  it('is 100 x 26 px with 13 px text', () => {
    expect(DEFAULT_COL_W).toBe(100)
    expect(DEFAULT_ROW_H).toBe(26)
    expect(DEFAULT_FONT_SIZE).toBe(13)
  })

  it('gives the column-letter header the same height as a row', () => {
    expect(COL_HEADER_H).toBe(DEFAULT_ROW_H)
  })

  it('lays out a never-resized column and row at the default', () => {
    const geo = createGeometry(createViewModel())
    expect(geo.cw(2)).toBe(100)
    expect(geo.rh(2)).toBe(26)
    expect(geo.colX(2)).toBe(ROW_HEADER_W + 200)
    expect(geo.rowY(2)).toBe(26 + 52)
  })

  it('keeps a saved width and height', () => {
    const vm = createViewModel()
    vm.setColWidth(1, 120)
    vm.setRowHeight(1, 28)
    const geo = createGeometry(vm)
    expect(geo.cw(1)).toBe(120)
    expect(geo.rh(1)).toBe(28)
  })
})
