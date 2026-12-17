import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { createViewModel } from '../../core/view-model'
import { useHiddenRows } from './useHiddenRows.js'

function setup(filterHidden: number[]) {
  const vm = createViewModel()
  let finishRefresh = () => {}
  const sortFilter = {
    computeHiddenRows: () => new Set(filterHidden),
    refresh: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishRefresh = resolve
        }),
    ),
  }
  const rows = useHiddenRows({
    getGrid: () => vm,
    currentSheet: ref('Sheet1'),
    sortFilter,
    onPainted: () => {},
    onFailure: () => {},
  })
  return { vm, rows, finish: () => finishRefresh() }
}

describe('useHiddenRows', () => {
  it('puts a hand-hidden row in the view before the filter refresh finishes', async () => {
    const { vm, rows, finish } = setup([3, 4])

    rows.hideRowsByHand([9])

    expect(vm.serialize().hiddenRows).toEqual([9])
    expect([...vm.hiddenRows].sort((a, b) => a - b)).toEqual([3, 4, 9])
    finish()
    await Promise.resolve()
    expect(vm.serialize().hiddenRows).toEqual([9])
  })

  it('keeps a hand-hidden row in the view while a filter also hides it', async () => {
    const { vm, rows, finish } = setup([3, 9])
    rows.manualHiddenRows.add(9)

    rows.applyHiddenRows()
    finish()
    await Promise.resolve()

    expect(vm.serialize().hiddenRows).toEqual([9])
    expect([...vm.hiddenRows].sort((a, b) => a - b)).toEqual([3, 9])
  })

  it('takes hand-hidden rows out of the view before the filter refresh finishes', () => {
    const { vm, rows } = setup([3])
    vm.setHiddenRows([3, 9])
    vm.setFilterHiddenRows([3])
    rows.manualHiddenRows.add(9)

    rows.unhideAllRowsByHand()

    expect(vm.serialize().hiddenRows).toEqual([])
    expect([...vm.hiddenRows]).toEqual([3])
  })
})
