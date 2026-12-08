import { describe, expect, it, vi } from 'vitest'

import type { CellMove } from '../../engine/move-refs'
import { openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

const move: CellMove = {
  from: { sheet: 'Main', rect: { r0: 0, c0: 0, r1: 4, c1: 0 } },
  to: 'Main',
  dr: 0,
  dc: 3,
}
const list = { type: 'list', options: ['Yes', 'No'] }

function ranges({ stores }: Editor) {
  const [chart] = stores.charts.list()
  const [pivot] = stores.pivot.list()
  return {
    name: stores.namedRanges.get('Sales')?.range,
    chart: chart?.sourceRange,
    pivot: pivot?.sourceRange,
    rule: stores.condFormat.getRules('Main').map(({ range }) => range),
    validation: [stores.validation.get('A2', 'Main'), stores.validation.get('D2', 'Main')],
  }
}

const before = {
  name: 'A1:A5',
  chart: 'A1:A5',
  pivot: 'A1:A5',
  rule: [{ r0: 1, c0: 0, r1: 4, c1: 0 }],
  validation: [list, null],
}
const after = {
  name: 'D1:D5',
  chart: 'D1:D5',
  pivot: 'D1:D5',
  rule: [{ r0: 1, c0: 3, r1: 4, c1: 3 }],
  validation: [null, list],
}

async function cutA1A5ToD1({ stores, sync }: Editor) {
  sync.server?.moveCells(
    { sheet: 'Main', r0: 0, c0: 0, r1: 4, c1: 0 },
    { sheet: 'Main', row: 0, col: 3 },
  )
  for (const follower of [stores.namedRanges, stores.charts, stores.pivot])
    follower.followMove(move)
  stores.condFormat.moveRules(move, { r0: 0, c0: 3, r1: 4, c1: 3 })
  stores.validation.set('D2', list, 'Main')
  stores.validation.clear('A2', 'Main')
  await sync.commit()
  await settle()
}

describe('cut cells take what points at them along', { timeout: 20_000 }, () => {
  it('moves names, charts, pivots and rules, one undo puts them back, for both people', async () => {
    const sheet = new Sheet()
    const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
    await type(ann, { A1: 'Sales', A2: '10', A3: '20', A4: '30', A5: '40' })
    ann.stores.namedRanges.add({ name: 'Sales', sheet: 'Main', range: 'A1:A5' })
    ann.stores.charts.add({
      sourceSheet: 'Main',
      sourceRange: 'A1:A5',
      position: { sheet: 'Main', x: 1, y: 2, width: 3, height: 4 },
    })
    ann.stores.pivot.add({
      sourceSheet: 'Main',
      sourceRange: 'A1:A5',
      rows: ['Sales'],
      values: [],
      outputSheet: 'Main',
      anchorRow: 0,
      anchorCol: 9,
    })
    ann.stores.condFormat.addRule(
      { range: { r0: 1, c0: 0, r1: 4, c1: 0 }, condition: { type: 'gt', value: '15' }, format: {} },
      'Main',
    )
    ann.stores.validation.set('A2', list, 'Main')
    await ann.sync.commit()
    await type(ann, { G1: '=SUM(Sales)' })
    await settle()
    expect(ranges(ben)).toEqual(before)

    await cutA1A5ToD1(ann)
    for (const editor of [ann, ben]) {
      expect(ranges(editor)).toEqual(after)
      expect((await shownIn(editor)).G1).toBe('100')
    }

    await ann.sync.undo()
    await settle()
    for (const editor of [ann, ben]) {
      expect(ranges(editor)).toEqual(before)
      expect(await shownIn(editor)).toMatchObject({ A2: '10', G1: '100' })
    }

    await ann.sync.redo()
    await settle()
    for (const editor of [ann, ben]) expect(ranges(editor)).toEqual(after)
  })
})
