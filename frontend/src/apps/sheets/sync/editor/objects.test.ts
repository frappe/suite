import { describe, expect, it, vi } from 'vitest'

import { Lists } from '../lists'
import type { Step } from '../steps'
import { TestWorkbook } from '../test-workbook'
import { ObjectIds } from './objectIds'
import { readObjects, writeObjects } from './storeObjects'
import { allStores, type AllStores } from './test-editors'

vi.mock('frappe-ui', () => ({ toast: {} }))

function fill(stores: AllStores) {
  stores.comments.addReply('B2', { author: 'a@x.in', name: 'A', text: 'Check', ts: 1 }, 'Main')
  stores.validation.set('B3', { type: 'list', options: ['Yes', 'No'] }, 'Main')
  stores.merge.merge(4, 1, 5, 2, 'Main')
  stores.protection.addRange({ r0: 1, c0: 1, r1: 3, c1: 2 }, 'Totals', 'Main')
  stores.protection.setSheetLocked(true, 'Data')
  stores.sortFilter.restore({
    Main: {
      range: { r0: 0, c0: 0, r1: 9, c1: 3 },
      byCol: { 2: { operator: 'inSet', values: ['Yes'] } },
    },
  })
  stores.hiddenGridlines.set('Main', true)
  stores.tabColors.set('Data', '#0e7490')
  stores.condFormat.addRule(
    { range: { r0: 0, c0: 1, r1: 9, c1: 1 }, condition: { type: 'gt', value: '5' }, format: {} },
    'Main',
  )
  stores.condFormat.addRule(
    { range: { r0: 0, c0: 2, r1: 9, c1: 2 }, condition: { type: 'formula', value: '=$B2>1' } },
    'Main',
  )
  stores.slicers.add(2, 400, 20, 'Main')
  stores.charts.add({
    sourceSheet: 'Data',
    sourceRange: 'B1:D10',
    chartType: 'bar',
    encoding: { x: 0, y: [1, 2] },
    position: { sheet: 'Main', x: 10, y: 20, width: 480, height: 320 },
  })
  stores.pivot.add({
    sourceSheet: 'Data',
    sourceRange: 'A1:C10',
    rows: ['City'],
    values: [{ field: 'Amount', agg: 'sum' }],
    outputSheet: 'Main',
    anchorRow: 20,
    anchorCol: 1,
  })
  stores.view.restore({ Main: { freezeRows: 1, freezeCols: 2, totalRows: 1200, totalCols: 40 } })
}

function shownIn(stores: AllStores) {
  const { formats: _formats, namedRanges: _names, protection, ...rest } = stores
  const protectedRanges = Object.entries(protection.snapshot()).map(
    ([name, { locked, ranges }]) => [name, locked, ranges.map(({ id: _id, ...range }) => range)],
  )
  return {
    ...Object.fromEntries(Object.entries(rest).map(([name, store]) => [name, store.snapshot()])),
    protectedRanges,
  }
}

const puts = (stores: AllStores, lists: Lists): Step[] =>
  [...readObjects(stores, lists, new ObjectIds())].map(([id, object]) => ({
    op: 'put',
    id,
    before: null,
    ...object,
  }))

function open(workbook: TestWorkbook) {
  const stores = allStores()
  const tabs = workbook.lists.live().map((tab) => {
    const { rows, cols } = workbook.looks(tab.id) ?? { rows: [], cols: [] }
    return { tab, objects: workbook.objects(tab.id), rows, cols }
  })
  writeObjects(stores, workbook.lists, tabs)
  return stores
}

describe("the editor's stores and the new sync's objects", () => {
  it('every kind of object opens in another browser as it was made', () => {
    const mine = allStores()
    fill(mine)
    const workbook = new TestWorkbook()
    const steps = puts(mine, workbook.lists)
    expect(workbook.apply({ ops: steps }).map(({ status }) => status)).toEqual(
      steps.map(() => 'write'),
    )
    expect(shownIn(open(workbook))).toMatchObject(shownIn(mine))
  })
})
