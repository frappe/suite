import { describe, expect, it } from 'vitest'

import type { StoreName } from './editor/glueStores'
import type { CellRange, ObjectType, ObjectValue, Step, Style } from './steps'
import { DATA, MAIN, set, TestWorkbook } from './test-workbook'

const B2: CellRange = ['0.2', '0.2', '0.2', '0.2']
const B2_TO_C4: CellRange = ['0.2', '0.2', '0.4', '0.3']

const put = (type: ObjectType, value: ObjectValue, id = `1.${type}`): Step => ({
  op: 'put',
  sheet: MAIN,
  type,
  id,
  value,
  before: null,
})

const size = (
  axis: 'row' | 'col',
  n: number,
  values: { size?: number; hidden?: boolean },
): Step => ({
  op: 'size',
  sheet: MAIN,
  axis,
  ids: [[0, n, 1]],
  set: { ...values, manual: axis === 'row' },
})

const look = {
  bold: true,
  backgroundColor: '#fff2cc',
  numberFormat: 'currency:INR:2',
  hyperlink: 'https://frappe.io',
  borderTop: { style: 'dashed', color: '#ff0000' },
  borderBottom: null,
}

const KINDS = {
  formats: [
    { op: 'format', sheet: MAIN, ranges: [[null, [[0, 3, 1]]]], set: { italic: true } },
    { op: 'format', sheet: MAIN, ranges: [[[[0, 4, 1]], null]], set: { color: '#333333' } },
    { op: 'format', sheet: MAIN, ranges: [[[[0, 2, 1]], [[0, 2, 1]]]], set: look },
  ],
  view: [
    size('row', 5, { size: 48 }),
    size('row', 6, { hidden: true }),
    size('col', 4, { size: 200, hidden: true }),
    put('freeze', { rows: 1, cols: 2 }),
    put('defaultSize', { row: 30, col: 100 }),
    put('extent', { rows: 1200, cols: 40 }),
  ],
  hiddenGridlines: [put('gridlines', { hidden: true })],
  tabColors: [put('tabColor', { color: '#0e7490' })],
  merge: [put('merge', { range: B2_TO_C4 })],
  comments: [
    put('comment', {
      range: B2,
      resolved: false,
      thread: [{ author: 'a@x.in', name: 'A', text: 'Check', ts: 1, mentions: ['b@x.in'] }],
    }),
  ],
  validation: [
    put('validation', { range: B2, type: 'list', options: ['Yes', 'No'], severity: 'warn' }),
  ],
  protection: [
    put('lock', { locked: true }),
    put('protectedRange', { range: B2_TO_C4, description: 'Totals' }),
  ],
  sortFilter: [
    put('filter', { range: B2_TO_C4, columns: { '0.3': { operator: 'inSet', values: ['Yes'] } } }),
  ],
  condFormat: [
    put('condFormat', {
      range: B2_TO_C4,
      order: 1,
      formula: '=$B2>100',
      format: { backgroundColor: '#f00' },
    }),
  ],
  slicers: [put('slicer', { col: '0.3', x: 400, y: 20 })],
  charts: [
    put('chart', {
      formula: '=Data!A1:C10',
      chartType: 'bar',
      encoding: { x: '0.1', y: ['0.2', '0.3'] },
      position: { x: 10, y: 20, width: 480, height: 320 },
    }),
  ],
  pivot: [
    put('pivot', {
      range: ['0.20', '0.1', '0.20', '0.1'],
      formula: '=Data!A1:C10',
      rows: ['City'],
      values: [{ field: 'Amount', agg: 'sum' }],
    }),
  ],
  namedRanges: [{ op: 'name', name: 'Prices', formula: 'Data!$A$1:$A$10', before: null }],
} satisfies Record<StoreName, Step[]>

const all: Step[] = Object.values(KINDS).flat()
const aRowAndAColumn = (sheet: string): Step[] => [
  { op: 'insert', sheet, axis: 'row', ids: [7, 1, 1], before: '0.1' },
  { op: 'insert', sheet, axis: 'col', ids: [7, 2, 1], before: '0.1' },
]

function objectsOf(workbook: TestWorkbook, sheet = MAIN) {
  return Object.fromEntries(
    workbook
      .objects(sheet)
      .map(([, type, { range, ...value }]) => [
        type,
        { ...value, box: range && workbook.range(sheet, range) },
      ]),
  )
}

describe('every kind of thing in a sheet', () => {
  it('follows its rows and columns, and formulas in it follow theirs', () => {
    const workbook = new TestWorkbook().do(...all, ...aRowAndAColumn(MAIN), ...aRowAndAColumn(DATA))
    expect(objectsOf(workbook)).toMatchObject({
      merge: { box: [2, 2, 4, 3] },
      comment: { box: [2, 2, 2, 2], thread: [{ text: 'Check' }] },
      validation: { box: [2, 2, 2, 2], options: ['Yes', 'No'] },
      protectedRange: { box: [2, 2, 4, 3], description: 'Totals' },
      filter: { box: [2, 2, 4, 3] },
      condFormat: { box: [2, 2, 4, 3], formula: '=$C3>100' },
      chart: { formula: '=Data!B2:D11', encoding: { x: '0.1', y: ['0.2', '0.3'] } },
      pivot: { box: [20, 1, 20, 1], formula: '=Data!B2:D11' },
    })
    expect(workbook.save(1).head.names).toEqual([{ name: 'Prices', formula: 'Data!$B$2:$B$11' }])
    expect(workbook.styleAt('C3')).toEqual(look)
    expect(workbook.styleAt('D5')).toEqual({ italic: true, color: '#333333' })
    expect(workbook.save(1).head.tabs[0]).toMatchObject({
      rowLines: [
        ['0.4', { color: '#333333' }, null],
        ['0.5', null, { size: 48, manual: true }],
        ['0.6', null, { hidden: true, manual: true }],
      ],
    })
  })

  it('is the same after a saved copy, and the copy of the copy is the same file', () => {
    const format = (row: number, look: Style): Step => ({
      op: 'format',
      sheet: MAIN,
      ranges: [[[[0, row, 1]], [[0, 9, 1]]]],
      set: look,
    })
    const sameLook = [
      format(1, { bold: true, color: '#000000' }),
      format(2, { color: '#000000', bold: true }),
    ]
    const workbook = new TestWorkbook().do(set({ A1: '1', B2: '$5' }), ...all, ...sameLook)
    const reopened = workbook.reopened()
    expect(objectsOf(reopened)).toEqual(objectsOf(workbook))
    expect(reopened.everything()).toEqual(workbook.everything())
    expect(JSON.stringify(reopened.save(1))).toBe(JSON.stringify(workbook.save(1)))
  })

  it('comes back when a deleted tab is restored, and is copied with a tab', () => {
    const workbook = new TestWorkbook().do(...all)
    const before = objectsOf(workbook)
    const [deleted] = workbook.apply({ ops: [{ op: 'tab', do: 'delete', sheet: MAIN }] })
    expect(workbook.objects(MAIN)).toEqual([])
    workbook.do(...(deleted?.undo ?? []))
    expect(objectsOf(workbook)).toEqual(before)
    const copy: Step = {
      op: 'tab',
      do: 'duplicate',
      from: MAIN,
      sheet: '7.9',
      name: 'Copy',
      before: null,
    }
    expect(objectsOf(workbook.do(copy), '7.9')).toEqual(before)
  })

  it('a comment and a validation follow their cell in a sort, and a range stays', () => {
    const sort: Step = { op: 'sort', sheet: MAIN, rows: [[0, 2, 3]], cols: null, order: [1, 2, 0] }
    expect(objectsOf(new TestWorkbook().do(...all, sort))).toMatchObject({
      comment: { box: [3, 1, 3, 1] },
      validation: { box: [3, 1, 3, 1] },
      merge: { box: [1, 1, 3, 2] },
    })
  })

  it('two people cannot both own a cell, a tab setting or a merged cell', () => {
    const workbook = new TestWorkbook().do(...all)
    const again = [
      put('comment', { range: B2, thread: [] }, '2.1'),
      put('tabColor', { color: '#000000' }, '2.2'),
      put('merge', { range: ['0.4', '0.3', '0.5', '0.3'] }, '2.3'),
    ]
    for (const step of again) expect(workbook.apply({ ops: [step] })).toEqual([{ status: 'skip' }])
  })
})

const heldPivot = (workbook: TestWorkbook) =>
  workbook.objects(MAIN).find(([, type]) => type === 'pivot')?.[2] ?? null

describe('a pivot table', () => {
  const pivot = KINDS.pivot
  const table = [
    ['City', 'SUM(Amount)'],
    ['Mumbai', 12.5],
  ]

  it('is shown in the sheet but is not typed text and is not saved', () => {
    const workbook = new TestWorkbook().do(...pivot, set({ D1: '=B21*2' }))
    const before = JSON.stringify(workbook.save(1))
    workbook.showPivot('1.pivot', table)
    workbook.evaluate()
    expect([workbook.shownAt('A20'), workbook.shownAt('D1')]).toEqual(['City', '25'])
    expect(workbook.textAt('A20')).toBe('')
    expect(JSON.stringify(workbook.save(1))).toBe(before)
  })

  it('does not keep the saved size taller on the page that shows it', () => {
    const shrink: Step = {
      op: 'put',
      sheet: MAIN,
      type: 'extent',
      id: `${MAIN}/extent`,
      value: { rows: 5, cols: 26 },
      before: { rows: 1000, cols: 26 },
    }
    const [shown, hidden] = [0, 1].map(() => new TestWorkbook().do(...pivot, set({ A1: 'x' })))
    shown?.showPivot('1.pivot', table)
    for (const workbook of [shown, hidden]) workbook?.do(shrink)
    expect([shown?.savedExtent(MAIN).rows, hidden?.savedExtent(MAIN).rows]).toEqual([5, 5])
  })

  it('stays shown when a change to it is skipped', () => {
    const workbook = new TestWorkbook().do(...pivot)
    workbook.showPivot('1.pivot', table)
    workbook.do(put('pivot', { rows: ['Other'] }))
    expect(workbook.shownAt('A20')).toBe('City')
  })

  it('keeps its labels when its rows move, and when typing over it is taken back', () => {
    const workbook = new TestWorkbook().do(...pivot)
    workbook.showPivot('1.pivot', [['2024-01-05', 'City']])
    const { takeBack } = workbook.try([
      { op: 'set', sheet: MAIN, cells: [['0.20', '0.1', 'typed', null, '']] },
      {
        op: 'put',
        sheet: MAIN,
        type: 'pivot',
        id: '1.pivot',
        value: null,
        before: heldPivot(workbook),
      },
    ])
    expect([workbook.shownAt('A20'), workbook.shownAt('B20')]).toEqual(['typed', ''])
    takeBack()
    expect([workbook.shownAt('A20'), workbook.shownAt('B20')]).toEqual(['2024-01-05', 'City'])
    workbook.do(...aRowAndAColumn(MAIN))
    expect([workbook.shownAt('B21'), workbook.textAt('B21')]).toEqual(['2024-01-05', ''])
  })

  it('moves with its rows, keeps typed text, and goes with its pivot', () => {
    const workbook = new TestWorkbook().do(...pivot, set({ B21: 'mine' }))
    workbook.showPivot('1.pivot', table)
    workbook.do(...aRowAndAColumn(MAIN))
    expect([workbook.shownAt('B21'), workbook.shownAt('C22')]).toEqual(['City', 'mine'])
    workbook.showPivot('1.pivot', [['Town']])
    expect([workbook.shownAt('B21'), workbook.shownAt('B22')]).toEqual(['Town', ''])
    workbook.do({
      op: 'put',
      sheet: MAIN,
      type: 'pivot',
      id: '1.pivot',
      value: null,
      before: heldPivot(workbook),
    })
    expect([workbook.shownAt('B21'), workbook.textAt('C22')]).toEqual(['', 'mine'])
  })
})
