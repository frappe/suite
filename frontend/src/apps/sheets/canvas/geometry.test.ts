import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'

import { createViewModel, type ViewModel } from '../core/view-model.js'
import { COL_HEADER_H, DEFAULT_ROW_H, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createMockCtx } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'

const CSS_W = 1000
const CSS_H = 600

function longSheet(customise: (vm: ViewModel) => void) {
  const vm = createViewModel()
  vm.setTotalRows(10_000)
  vm.setTotalCols(2_000)
  customise(vm)
  const geo = createGeometry(vm)
  const renderer = createRenderer(fromPartial(createMockCtx()), geo)
  let reads = 0
  for (const hidden of [vm.hiddenRows, vm.hiddenCols]) {
    const has = hidden.has.bind(hidden)
    hidden.has = (i) => (reads++, has(i))
  }
  const draw = () =>
    renderer.render(
      fromPartial({
        cssW: CSS_W,
        cssH: CSS_H,
        getValue: () => '',
        cells: {},
        sel: vm.sel.anchor,
        selEnd: vm.sel.head,
        selMode: 'cell',
        freeze: vm.freeze,
        zoom: 1,
      }),
    )
  return {
    sizeReadsAt(x: number, y: number) {
      Object.assign(vm.scroll, { x, y })
      draw()
      reads = 0
      draw()
      return reads
    },
  }
}

describe('drawing far from the start of a sheet', () => {
  it.each<[string, number, (vm: ViewModel) => void]>([
    ['plain', 9_900 * 28, () => {}],
    [
      'resized, hidden and frozen',
      9_900 * 28,
      (vm) => {
        vm.setRowHeight(5_000, 60)
        vm.setColWidth(1_000, 200)
        vm.setHiddenRows([10, 7_000])
        vm.setHiddenCols([5, 1_100])
        vm.setFreeze(2, 1)
      },
    ],
    [
      'a long hidden run in view',
      4_990 * 28,
      (vm) => vm.setHiddenRows(Array.from({ length: 4_900 }, (_, i) => 5_000 + i)),
    ],
  ])('costs at most twice a frame at the start: %s', (_, bottom, customise) => {
    const { sizeReadsAt } = longSheet(customise)
    const start = sizeReadsAt(0, 0)
    expect(sizeReadsAt(0, bottom)).toBeLessThanOrEqual(2 * start)
    expect(sizeReadsAt(1_900 * 120, 0)).toBeLessThanOrEqual(2 * start)
  })

  it('costs at most twice a plain frame with 5,000 hidden columns in view', () => {
    const wide = (vm: ViewModel) => vm.setTotalCols(6_000)
    const start = longSheet(wide).sizeReadsAt(0, 0)
    const hidden = longSheet((vm) => {
      wide(vm)
      vm.setHiddenCols(Array.from({ length: 5_000 }, (_, i) => 1 + i))
    })
    expect(hidden.sizeReadsAt(0, 0)).toBeLessThanOrEqual(2 * start)
  })
})

describe('positions follow every size change', () => {
  it.each<[string, (vm: ViewModel) => void, number, number]>([
    ['a row resize', (vm) => vm.setRowHeight(2, 40), 348, 1100],
    ['a column resize', (vm) => vm.setColWidth(2, 150), 334, 1150],
    ['hidden rows', (vm) => vm.setHiddenRows([2, 3]), 282, 1100],
    ['hidden columns', (vm) => vm.setHiddenCols([4]), 334, 1000],
    ['inserted rows', (vm) => vm.shiftRows(8, 2), 260, 1100],
    ['inserted columns', (vm) => vm.shiftCols(8, 2), 334, 1000],
    ['moved rows', (vm) => vm.remapRows((r) => (r === 8 ? 20 : r)), 260, 1100],
    ['moved columns', (vm) => vm.remapCols((c) => (c === 8 ? 20 : c)), 334, 1000],
    ['a loaded view', (vm) => vm.restore({ defaultRowH: 20, defaultColW: 80 }), 200, 800],
  ])('%s', (_, change, rowsAbove, colsBefore) => {
    const vm = createViewModel()
    vm.setRowHeight(8, 100)
    vm.setColWidth(8, 200)
    const geo = createGeometry(vm)
    expect([geo.rowY(10), geo.colX(10)]).toEqual([COL_HEADER_H + 334, ROW_HEADER_W + 1100])
    change(vm)
    expect([geo.rowY(10), geo.colX(10)]).toEqual([
      COL_HEADER_H + rowsAbove,
      ROW_HEADER_W + colsBefore,
    ])
  })
})

describe('the first visible row and column', () => {
  it('skips hidden ones and starts after the frozen ones', () => {
    const vm = createViewModel()
    vm.setFreeze(2, 1)
    vm.setHiddenRows([4, 5])
    vm.setHiddenCols([2])
    const geo = createGeometry(vm)
    expect([geo.firstVisRow(), geo.firstVisCol()]).toEqual([2, 1])
    Object.assign(vm.scroll, { x: 120, y: 2 * DEFAULT_ROW_H - 1 })
    expect([geo.firstVisRow(), geo.firstVisCol()]).toEqual([3, 3])
    vm.scroll.y = 2 * DEFAULT_ROW_H
    expect(geo.firstVisRow()).toBe(6)
    Object.assign(vm.scroll, { x: 1e9, y: 1e9 })
    expect([geo.firstVisRow(), geo.firstVisCol()]).toEqual([999, 25])
  })
})

describe('where a dragged row lands', () => {
  const at = (y: number) => ({ rect: { left: 0, top: 0 }, y: COL_HEADER_H + y })

  it('goes above or below a row by which half the pointer is in', () => {
    const vm = createViewModel()
    const geo = createGeometry(vm)
    const h = DEFAULT_ROW_H
    for (const [y, row] of [
      [5, 0],
      [h * 0.6, 1],
      [h * 1.4, 1],
      [h * 1.6, 2],
    ] as const) {
      const p = at(y)
      expect(geo.rowInsertIndex(p.y, p.rect), `y ${y}`).toBe(row)
    }
  })

  it('counts frozen rows, then the scrolled ones below them', () => {
    const vm = createViewModel()
    vm.setFreeze(2, 0)
    vm.scroll.y = DEFAULT_ROW_H * 10
    const geo = createGeometry(vm)
    const h = DEFAULT_ROW_H
    expect(geo.rowInsertIndex(at(h * 1.6).y, at(0).rect)).toBe(2)
    expect(geo.rowInsertIndex(at(h * 2 + 3).y, at(0).rect)).toBe(12)
  })

  it('skips hidden rows', () => {
    const vm = createViewModel()
    vm.setHiddenRows([1, 2])
    const geo = createGeometry(vm)
    expect(geo.rowInsertIndex(at(DEFAULT_ROW_H * 1.4).y, at(0).rect)).toBe(3)
  })
})
