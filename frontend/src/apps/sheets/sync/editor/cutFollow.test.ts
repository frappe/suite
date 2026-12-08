import { beforeEach, describe, expect, it, vi } from 'vitest'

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

describe(
  'undoing a cut and paste after someone else used the pasted cells',
  { timeout: 20_000 },
  () => {
    beforeEach(() => toast.info.mockClear())

    async function movedB5ToF5(first: Record<string, string> = {}) {
      const sheet = new Sheet()
      const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
      await type(ann, { B5: '50', B6: '7', H1: '=B6+1', ...first })
      await settle()
      ann.sync.server?.moveCells(
        { sheet: 'Main', r0: 4, c0: 1, r1: 4, c1: 1 },
        { sheet: 'Main', row: 4, col: 5 },
      )
      await ann.sync.commit()
      await settle()
      return { ann, ben }
    }

    it("moves the other person's formula back with the cells", async () => {
      const { ann, ben } = await movedB5ToF5()
      await type(ben, { D2: '=F5*2', E2: '=B6*3' })
      await settle()
      expect((await shownIn(ann)).D2).toBe('100')

      await ann.sync.undo()
      await settle()
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Main', true)).toMatchObject({
          B5: '50 50',
          D2: '=B5*2 100',
          E2: '=B6*3 21',
          H1: '=B6+1 8',
        })
      expect((await shownIn(ann)).F5).toBeUndefined()
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('refuses the undo, and changes nothing, when the other person changed the moved cells', async () => {
      const { ann, ben } = await movedB5ToF5()
      await type(ben, { D2: '=F5*2', F5: '60' })
      await settle()

      await ann.sync.undo()
      await settle()
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Main', true)).toMatchObject({ D2: '=F5*2 120', F5: '60 60' })
      for (const editor of [ann, ben]) expect((await shownIn(editor)).B5).toBeUndefined()
      expect(toast.info).toHaveBeenCalledWith("This can't be undone any more")
    })

    it('leaves a formula that read the pasted cells before the move as it was', async () => {
      const { ann, ben } = await movedB5ToF5({ D2: '=F5*2' })
      expect((await shownIn(ben)).D2).toBe('100')

      await ann.sync.undo()
      await settle()
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Main', true)).toMatchObject({ B5: '50 50', D2: '=F5*2 0' })
      expect(toast.info).not.toHaveBeenCalled()
    })

    it("moves the other person's formula back when the move was undone and redone first", async () => {
      const { ann, ben } = await movedB5ToF5()
      await ann.sync.undo()
      await settle()
      await ann.sync.redo()
      await settle()
      await type(ben, { D2: '=F5*2' })
      await settle()
      expect((await shownIn(ann)).D2).toBe('100')

      await ann.sync.undo()
      await settle()
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Main', true)).toMatchObject({ B5: '50 50', D2: '=B5*2 100' })
      expect(toast.info).not.toHaveBeenCalled()
    })
  },
)
