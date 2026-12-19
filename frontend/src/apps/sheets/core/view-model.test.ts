import { describe, expect, it } from 'vitest'

import { createViewModel, DEFAULT_TOTAL_ROWS } from './view-model.js'

describe('sizes', () => {
  it('defaults, then stores, never below the minimum', () => {
    const vm = createViewModel()
    expect(vm.colWidth(3)).toBe(100)
    expect(vm.rowHeight(3)).toBe(26)
    vm.setColWidth(3, 10)
    vm.setRowHeight(3, 5)
    expect(vm.colWidth(3)).toBe(30)
    expect(vm.rowHeight(3)).toBe(16)
  })

  it('inserting rows shifts heights at and after the insert point', () => {
    const vm = createViewModel()
    vm.setRowHeight(1, 40)
    vm.setRowHeight(2, 50)
    vm.shiftRows(2, 3)
    expect(vm.rowH).toEqual({ 1: 40, 5: 50 })
  })

  it('rows sized by hand move with inserts, deletes and moves', () => {
    const vm = createViewModel()
    vm.setRowManual(2, true)
    vm.setRowManual(6, true)
    vm.shiftRows(2, 3)
    expect([...vm.manualRows].sort()).toEqual([5, 9])
    vm.shiftRows(0, -1)
    expect([...vm.manualRows].sort()).toEqual([4, 8])
    vm.remapRows((r) => (r === 4 ? 0 : r))
    expect([...vm.manualRows].sort()).toEqual([0, 8])
    vm.setRowManual(0, false)
    expect([...vm.manualRows]).toEqual([8])
  })

  it('deleting columns shifts widths back without overwriting', () => {
    const vm = createViewModel()
    vm.setColWidth(2, 60)
    vm.setColWidth(3, 70)
    vm.shiftCols(2, -1)
    expect(vm.colW).toEqual({ 1: 60, 2: 70 })
  })

  it('a column move sends widths and hides through the map', () => {
    const vm = createViewModel()
    vm.setColWidth(0, 60)
    vm.setHiddenCols([1])
    vm.remapCols((c) => (c === 0 ? 1 : c === 1 ? 0 : c))
    expect(vm.colW).toEqual({ 1: 60 })
    expect([...vm.hiddenCols]).toEqual([0])
  })
})

describe('freeze, size, zoom', () => {
  it('freezing resets scroll', () => {
    const vm = createViewModel()
    vm.scroll.x = 300
    vm.scroll.y = 200
    vm.setFreeze(1, 2)
    expect(vm.freeze).toEqual({ rows: 1, cols: 2 })
    expect(vm.scroll).toEqual({ x: 0, y: 0 })
  })

  it('clamps the sheet size and zoom', () => {
    const vm = createViewModel()
    vm.setTotalRows(0)
    vm.setTotalCols(30.7)
    vm.setZoom(9)
    expect(vm.totalRows).toBe(1)
    expect(vm.totalCols).toBe(30)
    expect(vm.zoom).toBe(2.5)
  })
})

describe('serialize / restore', () => {
  it('round-trips widths, heights, freeze, hides, size and zoom', () => {
    const a = createViewModel()
    a.setColWidth(1, 150)
    a.setRowHeight(4, 60)
    a.setFreeze(2, 1)
    a.setHiddenRows([7, 9])
    a.setHiddenCols([3])
    a.setTotalRows(5000)
    a.setZoom(1.5)
    const b = createViewModel()
    b.restore(JSON.parse(JSON.stringify(a.serialize())))
    expect(b.serialize()).toEqual(a.serialize())
  })

  it('leaves filter hides out of the saved view', () => {
    const vm = createViewModel()
    vm.setHiddenRows([2, 5])
    vm.setFilterHiddenRows([5])
    expect(vm.serialize().hiddenRows).toEqual([2])
  })

  it('never saves the selection', () => {
    const vm = createViewModel()
    vm.sel.anchor = { r: 4, c: 4 }
    expect(JSON.stringify(vm.serialize())).not.toContain('anchor')
  })

  it('round-trips the rows sized by hand', () => {
    const a = createViewModel()
    a.setRowHeight(2, 80)
    a.setRowHeight(4, 60)
    a.setRowManual(4, true)
    const b = createViewModel()
    b.restore(JSON.parse(JSON.stringify(a.serialize())))
    expect([...b.manualRows]).toEqual([4])
  })

  it('treats every stored height in an older save as sized by hand', () => {
    const vm = createViewModel()
    vm.restore({ rowH: { 2: 80, 7: 40 } })
    expect([...vm.manualRows].sort()).toEqual([2, 7])
  })

  it("sizes every row and column without its own from the sheet's default", () => {
    const vm = createViewModel()
    vm.restore({ rowH: { 2: 28 }, colW: { 1: 120 }, defaultRowH: 40, defaultColW: 145 })
    expect([vm.rowHeight(0), vm.rowHeight(2), vm.colWidth(0), vm.colWidth(1)]).toEqual([
      40, 28, 145, 120,
    ])
    expect(vm.serialize()).toMatchObject({ defaultRowH: 40, defaultColW: 145 })
    vm.restore({})
    expect([vm.rowHeight(0), vm.colWidth(0)]).toEqual([26, 100])
    expect(vm.serialize()).not.toHaveProperty('defaultRowH')
    expect(vm.serialize()).not.toHaveProperty('defaultColW')
  })

  it('reads a broken sheet default as the grid default, and never below the minimum', () => {
    const vm = createViewModel()
    vm.restore({ defaultRowH: Number.NaN, defaultColW: 4 })
    expect([vm.rowHeight(0), vm.colWidth(0)]).toEqual([26, 30])
  })

  it('a view without a size goes back to the default, and drops old filter tags', () => {
    const vm = createViewModel()
    vm.setTotalRows(100_000)
    vm.setHiddenRows([3])
    vm.setFilterHiddenRows([3])
    vm.restore({ colW: {} })
    expect(vm.totalRows).toBe(DEFAULT_TOTAL_ROWS)
    expect(vm.filterHiddenRows.size).toBe(0)
    expect(vm.hiddenRows.size).toBe(0)
  })

  it('a same-sheet restore keeps the filter hides until the filter is applied again', () => {
    const vm = createViewModel()
    vm.setHiddenRows([2, 6, 7, 8])
    vm.setFilterHiddenRows([6, 7, 8])
    vm.restore({ ...vm.serialize(), hiddenRows: [9] }, { keepFilter: true })
    expect([...vm.hiddenRows].sort((a, b) => a - b)).toEqual([6, 7, 8, 9])
    expect([...vm.filterHiddenRows]).toEqual([6, 7, 8])
    expect(vm.serialize().hiddenRows).toEqual([9])
  })

  it('a same-sheet restore keeps a row hidden by hand that the filter also hides', () => {
    const vm = createViewModel()
    vm.setHiddenRows([4, 6, 7, 8])
    vm.setFilterHiddenRows([6, 7, 8])
    vm.restore({ hiddenRows: [4, 7] }, { keepFilter: true })
    expect([...vm.hiddenRows].sort((a, b) => a - b)).toEqual([4, 6, 7, 8])
    expect(vm.serialize().hiddenRows).toEqual([4, 7])
  })
})
