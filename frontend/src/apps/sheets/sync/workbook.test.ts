import { Model } from '@ironcalc/wasm'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createWorkbook } from '../core/workbook'
import type { CellEdit, Step } from './steps'
import { DATA, emptyCopy, MAIN, set, TestWorkbook } from './test-workbook'
import type { TabSize } from './workbook'

const insertRow = (before: string | null, n: number, sheet = MAIN): Step => ({
  op: 'insert',
  sheet,
  axis: 'row',
  ids: [7, n, 1],
  before,
})
const deleteRow = (n: number): Step => ({
  op: 'delete',
  sheet: MAIN,
  axis: 'row',
  ids: [[0, n, 1]],
})
const undoOf = (workbook: TestWorkbook, step: Step): Step[] =>
  workbook.apply({ ops: [step] })[0]?.undo ?? []

afterEach(() => {
  vi.restoreAllMocks()
})

describe('cell text', () => {
  const typed = [
    "'007",
    '0.30000000000000004',
    '12345678901234567890',
    '0.000001',
    '₹500',
    '$7',
    '20%',
  ]

  it('is what was typed, also after rows move and in a saved copy', () => {
    const cells = Object.fromEntries(typed.map((text, i) => [`A${i + 1}`, text]))
    const workbook = new TestWorkbook().do(set(cells), insertRow('0.1', 1))
    for (const copy of [workbook, workbook.reopened()])
      for (const [i, text] of typed.entries()) expect(copy.textAt(`A${i + 2}`)).toBe(text)
  })

  it('keeps a date the way it was typed, whatever it looks like', () => {
    const dates = { A1: '03/04/2026', A2: '25/12/2026', A3: '2026-12-25' }
    const months = { C1: '=MONTH(A1)', C3: '=MONTH(A3)' }
    const dayFirst: Step = {
      op: 'format',
      sheet: MAIN,
      ranges: [[null, [[0, 1, 1]]]],
      set: { numberFormat: 'date:DD/MM/YYYY' },
    }
    const sort: Step = { op: 'sort', sheet: MAIN, rows: [[0, 1, 3]], cols: null, order: [2, 1, 0] }
    const workbook = new TestWorkbook().do(set(dates), set(months), dayFirst)
    const undo = undoOf(workbook, deleteRow(1))
    workbook.do(...undo, sort, insertRow('0.1', 1))
    for (const copy of [workbook, workbook.reopened()]) {
      const texts = ['A2', 'A3', 'A4'].map((cell) => copy.textAt(cell))
      expect(texts).toEqual(['2026-12-25', '25/12/2026', '03/04/2026'])
      copy.do(set({ A1: texts[0] ?? '', A3: texts[2] ?? '' }))
      expect(['C2', 'C4'].map((cell) => copy.shownAt(cell))).toEqual(['12', '3'])
      expect(copy.shownAt('A4')).toBe('03/04/2026')
      expect(copy.styleAt('A4')).toMatchObject({ numberFormat: 'date:DD/MM/YYYY' })
    }
  })

  it('keeps a date that is given a day-first format in IronCalc', () => {
    const step: Step = {
      op: 'set',
      sheet: MAIN,
      cells: [['0.1', '0.1', '03/04/2026', 'dd/mm/yyyy', null]],
    }
    const workbook = new TestWorkbook().do(step, set({ B1: '=MONTH(A1)' }))
    expect(workbook.shownAt('A1')).toBe('04/03/2026')
    for (const copy of [workbook, workbook.reopened()]) {
      const text = copy.textAt('A1') ?? ''
      expect([text, copy.shownAt('B1')]).toEqual(['03/04/2026', '3'])
      expect(copy.do(set({ A1: text })).shownAt('B1')).toBe('3')
    }
  })

  it('keeps the digits of a tab name in a formula', () => {
    const text = '=SUM(जू12345678901234567!A1:A5)'
    expect(new TestWorkbook().do(set({ A1: text })).textAt('A1')).toBe(text)
  })

  it('gives a copied long number every digit', () => {
    const workbook = new TestWorkbook().do(set({ A1: '1234567890123456' }), insertRow('0.1', 1))
    for (const copy of [workbook, workbook.reopened()]) {
      const text = copy.textAt('A2') ?? ''
      copy.do(set({ B1: text, C1: '=(B2-A2)+1', D1: '=A2-1234567890123000' }))
      expect([text, copy.shownAt('C2'), copy.shownAt('D2')]).toEqual([
        '1234567890123456',
        '1',
        '456',
      ])
    }
  })

  it('keeps every digit of a long number in a formula while rows and columns move', () => {
    const long = '=1234567890123456-1234567890123000'
    const short = { C5: '=0.1+2', D5: '=1E+20' }
    const workbook = new TestWorkbook().do(set({ A5: long, B5: '=A5+1234567890123456', ...short }))
    const shortTexts = ['C5', 'D5'].map((cell) => workbook.textAt(cell))
    const insertCol: Step = {
      op: 'insert',
      sheet: MAIN,
      axis: 'col',
      ids: [7, 2, 1],
      before: '0.1',
    }
    workbook.do(insertRow('0.1', 1))
    expect([workbook.textAt('A6'), workbook.textAt('B6')]).toEqual([long, '=A6+1234567890123456'])
    workbook.do(deleteRow(2))
    expect([workbook.textAt('A5'), workbook.textAt('B5')]).toEqual([long, '=A5+1234567890123456'])
    const moveUp: Step = { op: 'move', sheet: MAIN, axis: 'row', ids: [[0, 5, 1]], before: '0.1' }
    workbook.do(insertCol, moveUp)
    for (const copy of [workbook, workbook.reopened(), workbook.reopenedFast()]) {
      expect([copy.textAt('B2'), copy.textAt('C2')]).toEqual([long, '=B2+1234567890123456'])
      expect(['D2', 'E2'].map((cell) => copy.textAt(cell))).toEqual(shortTexts)
      expect(copy.shownAt('B2')).toBe('460')
    }
  })

  it('calculates a formula with the digits that its text keeps', () => {
    const cells = {
      A1: '=0.30000000000000004+Z1',
      A2: '=TEXTJOIN("",TRUE,A1,"0.30000000000000004")',
      A3: '+0.70000000000000004+Z1',
      A4: '=TEXTJOIN("",TRUE,A3)',
      A5: '-0.30000000000000004',
      A6: '-0.00000001234567890123456',
    }
    const workbook = new TestWorkbook().do(set(cells))
    for (const copy of [workbook, workbook.reopened()]) {
      expect(['A1', 'A3', 'A5'].map((cell) => copy.textAt(cell))).toEqual([
        '=0.30000000000000004+Z1',
        '=0.7+Z1',
        '-0.30000000000000004',
      ])
      expect([copy.shownAt('A2'), copy.shownAt('A4')]).toEqual(['0.30.30000000000000004', '0.7'])
      expect(copy.shownAt('A6')).toBe('-0.000000012')
    }
  })

  it('shows what the editor shows today for the same typing', () => {
    const inputs = ['$5', '50%', '₹500', '12/25/2026', '1,234.5', '=A1*2', '=A2*3', '7', 'x', '007']
    const editor = createWorkbook()
    const workbook = new TestWorkbook()
    const type = (row: number, input: string) => {
      const payload = { sheet: 'Sheet1', row, col: 1, input }
      editor.apply({ id: `c${row}${input}`, actor: 't', ts: 1, type: 'setInput', payload })
      workbook.do(set({ [`A${row}`]: input }))
    }
    inputs.forEach((input, i) => type(i + 1, input))
    inputs.forEach((_, i) => type(i + 1, inputs[(i + 3) % inputs.length] ?? ''))
    inputs.forEach((_, i) =>
      expect(workbook.shownAt(`A${i + 1}`)).toBe(editor.getDisplayValue('Sheet1', i + 1, 1)),
    )
  })

  it('is empty where a formula spilled, so typing there works in every browser', () => {
    const workbook = new TestWorkbook().do(set({ A1: '1', A2: '2', C1: '=A1:A2*2' }))
    expect(workbook.shownAt('C2')).toBe('4')
    expect(workbook.textAt('C2')).toBe('')
  })

  it('is empty where a formula spilled a text that starts with =', () => {
    const workbook = new TestWorkbook().do(set({ A1: 'x', A2: "'=1+1", C1: '=A1:A2' }))
    expect([workbook.shownAt('C2'), workbook.textAt('C2')]).toEqual(['=1+1', ''])
  })

  it('keeps a number that is given a date format', () => {
    const step: Step = {
      op: 'set',
      sheet: MAIN,
      cells: [['0.1', '0.1', '45000', 'dd/mm/yyyy', null]],
    }
    const workbook = new TestWorkbook().do(step, set({ B1: '=A1+1' }))
    expect(workbook.reopened().everything()).toEqual(workbook.everything())
    expect(workbook.textAt('A1')).toBe('45000')
  })

  it('takes a formula that names a missing tab', () => {
    const workbook = new TestWorkbook().do(set({ A1: '=Nope!A1*2', A2: 'next' }))
    expect([workbook.textAt('A1'), workbook.textAt('A2')]).toEqual(['=Nope!A1*2', 'next'])
  })

  it('keeps the first of two edits, and stops the rest of the second change', () => {
    const workbook = new TestWorkbook().do(set({ A1: 'mine' }))
    const results = workbook.apply({
      ops: [
        { op: 'set', sheet: MAIN, cells: [['0.1', '0.1', 'theirs', null, '']] },
        set({ B1: 'next' }),
        insertRow('0.1', 1),
      ],
    })
    expect(results.map((r) => r.status ?? r.full)).toEqual([false, 'stopped', undefined])
    expect([workbook.textAt('A2'), workbook.textAt('B2')]).toEqual(['mine', ''])
  })
})

describe('layout changes', () => {
  const formulas = { A1: '1', A2: '2', A3: '3', C1: '=SUM(A1:A3)', D1: '=A2*10' }

  it('sorts formatted cells with one clear per column and one format per cell', () => {
    const rows = 20
    const cells: CellEdit[] = []
    for (let r = 1; r <= rows; r++)
      cells.push(
        [`0.${r}`, '0.1', String(r * 1.5), '"$"#,##0.00', null],
        [`0.${r}`, '0.2', `=A${r}/100`, '0%', null],
        [`0.${r}`, '0.3', `n${r}`, null, null],
      )
    const workbook = new TestWorkbook().do({ op: 'set', sheet: MAIN, cells })
    const order = Array.from({ length: rows }, (_, i) => rows - 1 - i)
    const sort: Step = { op: 'sort', sheet: MAIN, rows: [[0, 1, rows]], cols: null, order }
    const cleared = vi.spyOn(Model.prototype, 'rangeClearAll')
    const formatted = vi.spyOn(Model.prototype, 'updateRangeStyle')
    workbook.do(sort)
    expect([cleared.mock.calls.length, formatted.mock.calls.length]).toEqual([3, rows * 2])
    for (const copy of [workbook, workbook.reopened()]) {
      const row = (r: number) =>
        ['A', 'B', 'C'].map((col) => [copy.textAt(`${col}${r}`), copy.shownAt(`${col}${r}`)])
      expect([row(1), row(rows)]).toEqual([
        [
          ['30', '$30.00'],
          ['=A1/100', '30%'],
          ['n20', 'n20'],
        ],
        [
          ['1.5', '$1.50'],
          ['=A20/100', '2%'],
          ['n1', 'n1'],
        ],
      ])
    }
  })

  it('undo of overlapping deletes brings the formulas back, whoever undoes first', () => {
    const workbook = new TestWorkbook().do(set({ ...formulas, E1: '=A2+A3' }))
    const second = undoOf(workbook, deleteRow(2))
    const third = undoOf(workbook, deleteRow(3))
    expect([workbook.textAt('D1'), workbook.textAt('E1')]).toEqual(['=#REF!*10', '=#REF!+#REF!'])
    workbook.do(...second).do(...third)
    expect([workbook.textAt('C1'), workbook.textAt('D1'), workbook.textAt('E1')]).toEqual([
      '=SUM(A1:A3)',
      '=A2*10',
      '=A2+A3',
    ])
    expect(workbook.shownAt('C1')).toBe('6')
  })

  it('a lost reference comes back in a workbook opened after the delete', () => {
    const workbook = new TestWorkbook().do(set(formulas))
    const undo = undoOf(workbook, deleteRow(2))
    expect(
      workbook
        .reopened()
        .do(...undo)
        .textAt('D1'),
    ).toBe('=A2*10')
  })

  it('text where a deleted row and column cross waits until both are back', () => {
    const workbook = new TestWorkbook().do(set({ B2: 'corner' }))
    const row = undoOf(workbook, deleteRow(2))
    const col = undoOf(workbook, { op: 'delete', sheet: MAIN, axis: 'col', ids: [[0, 2, 1]] })
    expect(workbook.do(...row).textAt('B2')).toBe('')
    expect(
      workbook
        .reopened()
        .do(...col)
        .textAt('B2'),
    ).toBe('corner')
  })

  it('moving the first row of a summed range keeps the sum', () => {
    const move: Step = { op: 'move', sheet: MAIN, axis: 'row', ids: [[0, 1, 1]], before: '0.4' }
    const workbook = new TestWorkbook().do(set({ ...formulas, C1: '', C9: '=SUM(A1:A3)' }), move)
    expect([workbook.textAt('C9'), workbook.shownAt('C9')]).toEqual(['=SUM(A1:A3)', '6'])
  })

  it('typed text survives a move that shifts its row away and back', () => {
    const move: Step = {
      op: 'move',
      sheet: MAIN,
      axis: 'row',
      ids: [
        [0, 1, 1],
        [0, 4, 1],
      ],
      before: '0.5',
    }
    const workbook = new TestWorkbook().do(set({ A4: "'007", B4: '1234567890123456' }), move)
    workbook.do(set({ D4: '=B4-1234567890123000' }))
    expect([workbook.shownAt('A4'), workbook.shownAt('D4')]).toEqual(['007', '456'])
    expect(workbook.reopened().everything()).toEqual(workbook.everything())
  })

  it('a column goes in beside a formula that fills its row, calculated or not', () => {
    const workbook = new TestWorkbook().do(set({ A9: '=1:1*2', A1: '4' }, DATA))
    const insert: Step = { op: 'insert', sheet: DATA, axis: 'col', ids: [7, 1, 1], before: '0.2' }
    const uncalculated = new TestWorkbook(workbook.save(1))
    uncalculated.apply({ ops: [insert] })
    for (const copy of [workbook.do(insert), uncalculated])
      expect(copy.textAt('A9', DATA)).toBe('=1:1*2')
  })

  it('a copied tab keeps its formulas to other tabs, also to a missing one', () => {
    const workbook = new TestWorkbook().do(
      set({ A1: '=Budget!A1:A3', A2: '=Data!A5', A3: '=B9', A4: '=Main!B9' }),
      { op: 'tab', do: 'duplicate', from: MAIN, sheet: '7.2', name: 'Copy', before: null },
    )
    const texts = ['A1', 'A2', 'A3'].map((cell) => workbook.textAt(cell, '7.2'))
    expect(texts).toEqual(['=Budget!A1:A3', '=Data!A5', '=B9'])
    expect(workbook.textAt('A4', '7.2')).toBe('=Copy!B9')
  })

  it('a deleted tab comes back with its contents, and formulas find it under a new name', () => {
    const workbook = new TestWorkbook().do(
      set({ A1: '5' }, DATA),
      set({ A1: '=Data!A1*2', A2: '=Sheet1!A1+Sheet3!A1', A3: '=data!A1*3' }),
    )
    const [restore] = undoOf(workbook, { op: 'tab', do: 'delete', sheet: DATA })
    workbook.do({ op: 'tab', do: 'add', sheet: '7.1', name: 'Other', before: null })
    expect([workbook.textAt('A1'), workbook.textAt('A2')]).toEqual([
      '=#REF!*2',
      '=Sheet1!A1+Sheet3!A1',
    ])
    if (restore?.op === 'restore') workbook.do({ ...restore, name: 'Data (2)' })
    expect([workbook.textAt('A1'), workbook.shownAt('A1')]).toEqual(["='Data (2)'!A1*2", '10'])
    expect([workbook.textAt('A3'), workbook.shownAt('A3')]).toEqual(["='Data (2)'!A1*3", '15'])
  })

  it.each(['जून', 'खाता', 'क्या', 'ไทย', 'été', 'Q 1', "it's", 'R1C1', '2026'])(
    'a formula follows its cell in a tab named %s',
    (name) => {
      const rename: Step = { op: 'tab', do: 'rename', sheet: DATA, name, was: 'Data' }
      const workbook = new TestWorkbook().do(
        set({ A1: '=Data!A5', A2: '=SUM(Data!A4:A6)' }),
        rename,
      )
      const [one, sum] = [workbook.textAt('A1') ?? '', workbook.textAt('A2') ?? '']
      workbook.do(insertRow('0.1', 1, DATA))
      expect(workbook.textAt('A1')).toBe(one.replace('A5', 'A6'))
      const row: Step = { op: 'delete', sheet: DATA, axis: 'row', ids: [[0, 4, 1]] }
      const undo = undoOf(workbook, row)
      expect(workbook.textAt('A2')).toBe(sum.replace('A4:A6', 'A5:A6'))
      workbook.do(...undo)
      expect(workbook.textAt('A2')).toBe(sum.replace('A4:A6', 'A5:A7'))
      expect(workbook.reopened().textAt('A1')).toBe(one.replace('A5', 'A6'))
    },
  )

  it('a defined name follows its cell', () => {
    const name: Step = { op: 'name', name: 'Rate', formula: 'Main!$A$2', before: null }
    const workbook = new TestWorkbook().do(set(formulas), name, set({ F1: '=Rate*2' }))
    workbook.do(insertRow('0.1', 1), {
      ...name,
      to: 'Tax',
      formula: 'Main!$A$3',
      before: 'Main!$A$3',
    })
    expect([workbook.textAt('F2'), workbook.shownAt('F2')]).toEqual(['=Tax*2', '4'])
  })
})

describe('the date order of a spreadsheet', () => {
  const dateOrder = (order: 'dmy' | 'mdy' | null, before: 'dmy' | 'mdy' | null): Step => ({
    op: 'put',
    sheet: null,
    type: 'dateOrder',
    id: 'dateOrder',
    value: order && { order },
    before: before && { order: before },
  })

  it('is month first until it is set, and setting it rewrites no cell', () => {
    const workbook = new TestWorkbook().do(set({ A1: '03/04/2026', B1: '=MONTH(A1)' }))
    const cells = workbook.everything()
    expect([workbook.dateOrder, workbook.save(1).head.dateOrder]).toEqual(['mdy', undefined])
    workbook.do(dateOrder('dmy', null))
    expect(workbook.everything()).toEqual(cells)
    expect(workbook.save(1).head).toMatchObject({ locale: 'en', dateOrder: 'dmy' })
    expect(workbook.reopened().dateOrder).toBe('dmy')
  })

  it('keeps the first of two changes, can be taken back, and follows a restored version', () => {
    const workbook = new TestWorkbook(emptyCopy, () => emptyCopy).do(dateOrder('dmy', null))
    expect(workbook.apply({ ops: [dateOrder('mdy', null)] })).toEqual([{ status: 'skip' }])
    const { takeBack } = workbook.try([dateOrder('mdy', 'dmy')])
    expect(workbook.dateOrder).toBe('mdy')
    takeBack()
    expect(workbook.dateOrder).toBe('dmy')
    expect(workbook.do({ op: 'load', rev: 0 }).dateOrder).toBe('mdy')
  })
})

describe('a value does not depend on what happened before', () => {
  const addTab: Step = { op: 'tab', do: 'add', sheet: '7.1', name: 'Later', before: null }
  const numbers = { A1: '1', A2: '2', A3: '3' }
  const range = 'Main!$A$1:$A$3'
  const joined = '=TEXTJOIN(",",FALSE,A:A)'

  it.each<[string, Step[][]]>([
    [
      'a name defined after the formula that uses it',
      [
        [set({ ...numbers, C1: '=Rng' })],
        [{ op: 'name', name: 'Rng', formula: range, before: null }],
      ],
    ],
    [
      'a tab added after the formula that uses it',
      [[set({ C1: '=Later!A1:A3' })], [addTab, set(numbers, '7.1')]],
    ],
    [
      'two formulas that fill the same cell',
      [[set({ A3: '=SEQUENCE(1,3)' })], [set({ B1: '=SEQUENCE(3)' })]],
    ],
    [
      'a formula that fills fewer cells',
      [[set({ D1: '5', A1: '=SEQUENCE(D1)' })], [set({ D1: '2', C1: joined })]],
    ],
    ['a cleared cell', [[set({ A1: 'a', A100: 'x' })], [set({ A100: '' })], [set({ B1: joined })]]],
    [
      'a cleared number format',
      [[set({ A1: 'a', A100: '5%' })], [set({ A100: '' })], [set({ B1: joined })]],
    ],
    [
      'a cleared formula',
      [[set({ A1: 'a', A100: '=INDEX(A:A,1)' })], [set({ A100: '' })], [set({ B1: joined })]],
    ],
    [
      'a formula changed to fill fewer cells',
      [[set({ A1: '=SEQUENCE(50)' })], [set({ A1: '=SEQUENCE(2)' })], [set({ B1: joined })]],
    ],
    [
      'text typed in a filled cell',
      [
        [set({ A1: '=SEQUENCE(50,2)' })],
        [set({ B3: 'x' })],
        [set({ D1: '=TEXTJOIN(",",FALSE,B:B)' })],
      ],
    ],
    [
      'a row added inside filled cells',
      [[set({ A1: '=SEQUENCE(5)' })], [insertRow('0.3', 1)], [set({ C1: joined })]],
    ],
    [
      'a formula cleared right after a tab got another name',
      [
        [set({ A1: 'a', A2: '=SEQUENCE(5)+Ghost!A1' })],
        [{ op: 'tab', do: 'rename', sheet: DATA, name: 'Costs', was: 'Data' }, set({ A2: '' })],
        [set({ B1: joined })],
      ],
    ],
    [
      'a name that covers more cells than before',
      [
        [{ op: 'name', name: 'Rng', formula: 'Main!$D$1', before: null }, set({ A9: '=Rng*2' })],
        [{ op: 'name', name: 'Rng', formula: 'Main!$D$1:$D$5', before: 'Main!$D$1' }],
        [{ op: 'name', name: 'Rng', formula: 'Main!$D$1', before: 'Main!$D$1:$D$5' }],
        [set({ B1: joined })],
      ],
    ],
    [
      'a copied tab with a formula to a missing tab',
      [
        [set({ ...numbers, C1: '=Budget!A1:A3' })],
        [{ op: 'tab', do: 'duplicate', from: MAIN, sheet: '7.2', name: 'Copy', before: null }],
      ],
    ],
    [
      'a name defined while its tab is deleted',
      [
        [set({ A1: '5', A2: '6' }, DATA)],
        [{ op: 'tab', do: 'delete', sheet: DATA }],
        [{ op: 'name', name: 'Rate', formula: 'Data!$A$1', before: null }, set({ A1: '=Rate' })],
        [{ op: 'restore', sheet: DATA, name: 'Data', cells: [['0.1', '0.1', '5', null]] }],
        [insertRow('0.1', 1, DATA)],
      ],
    ],
  ])('%s', (_, changes) => {
    const calculatedOften = new TestWorkbook()
    const calculatedOnce = new TestWorkbook()
    let alwaysReopened = new TestWorkbook()
    for (const ops of changes) {
      calculatedOften.do(...ops)
      calculatedOnce.apply({ ops })
      alwaysReopened = alwaysReopened.reopened().do(...ops)
    }
    calculatedOnce.evaluate()
    const reopened = calculatedOften.reopened().everything()
    const fast = calculatedOften.reopenedFast()
    expect(fast.do().everything()).toEqual(reopened)
    expect(alwaysReopened.everything()).toEqual(reopened)
    expect(calculatedOften.everything()).toEqual(reopened)
    expect(calculatedOnce.everything()).toEqual(reopened)
  })
})

describe('reading a workbook', () => {
  const read = new TestWorkbook().do(
    set({ A1: '$7', A2: '12/25/2026', A3: 'b', B1: '=A1*2', C1: '=A1:A2*2' }),
    { op: 'name', name: 'Rate', formula: 'Main!$A$1', before: null },
  )

  it('lists the cells with text of a tab or of some rows, without what a formula spilled', () => {
    expect([...read.filled(MAIN)].map(([r, c]) => `${r}/${c}`).sort()).toEqual([
      '0.1/0.1',
      '0.1/0.2',
      '0.1/0.3',
      '0.2/0.1',
      '0.3/0.1',
    ])
    expect([...read.filled(MAIN, { axis: 'row', ids: [[0, 2, 2]] })]).toEqual([
      ['0.2', '0.1'],
      ['0.3', '0.1'],
    ])
  })

  it('gives values to sort by, formulas, names and what a cell shows', () => {
    expect(read.sortValue(MAIN, '0.2', '0.1')).toBe(46381)
    expect([...read.formulas()].map(({ r, c }) => [r, c])).toEqual([
      ['0.1', '0.2'],
      ['0.1', '0.3'],
    ])
    expect(read.names()).toMatchObject([{ name: 'Rate', formula: 'Main!$A$1' }])
    expect(read.cellAt(MAIN, 0, 0)).toMatchObject({ shown: '$7', content: '7', isNumber: true })
  })

  it('asks the engine only for what is read of a cell', () => {
    const styled = vi.spyOn(Model.prototype, 'getCellStyle')
    const formatted = vi.spyOn(Model.prototype, 'getFormattedCellValue')
    const typed = vi.spyOn(Model.prototype, 'getCellType')
    const cell = read.cellAt(MAIN, 0, 0)
    expect(cell?.content).toBe('7')
    expect([styled, formatted, typed].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0])
    expect([cell?.numFmt, cell?.numFmt, cell?.shown]).toEqual(['$#,##0', '$#,##0', '$7'])
    expect([styled, formatted, typed].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 0])
  })
})

describe('taking back unsent steps', () => {
  it('leaves exactly what was there', () => {
    const workbook = new TestWorkbook().do(set({ A1: '20%', A2: '=data!A1*2', A3: "'007" }))
    const before = JSON.stringify(workbook.save(1))
    const formula = workbook.textAt('A2')
    const { takeBack } = workbook.try([
      set({ A1: 'x', A2: '', A3: '8', B1: 'new' }),
      { op: 'format', sheet: MAIN, ranges: [[null, [[0, 1, 2]]]], set: { bold: true } },
      { op: 'format', sheet: MAIN, ranges: [[[[0, 1, 2]], [[0, 3, 1]]]], set: { color: '#f00' } },
      { op: 'size', sheet: MAIN, axis: 'row', ids: [[0, 1, 2]], set: { size: 60 } },
    ])
    expect(workbook.textAt('A1')).toBe('x')
    takeBack()
    expect(workbook.textAt('A2')).toBe(formula)
    expect(JSON.stringify(workbook.save(1))).toBe(before)
  })
})

describe('the size of a tab', () => {
  const deleteLines = (axis: 'row' | 'col', from: number, count: number): Step => ({
    op: 'delete',
    sheet: MAIN,
    axis,
    ids: [[0, from, count]],
  })
  const extent = (rows: number, cols: number, before: TabSize | null = null): Step => ({
    op: 'put',
    sheet: MAIN,
    type: 'extent',
    id: `${MAIN}/extent`,
    value: { rows, cols },
    before,
  })
  const sizeOf = (workbook: TestWorkbook) => workbook.shownExtent(MAIN)

  it('gets smaller by the rows and columns deleted, also below 1000 by 26', () => {
    const workbook = new TestWorkbook().do(deleteLines('row', 1, 3), deleteLines('col', 1, 2))
    expect(sizeOf(workbook)).toEqual({ rows: 997, cols: 24 })
    workbook.do(deleteLines('row', 4, 990), deleteLines('col', 3, 20))
    expect(sizeOf(workbook)).toEqual({ rows: 7, cols: 4 })
    expect(sizeOf(workbook.reopened())).toEqual({ rows: 7, cols: 4 })
  })

  it('keeps at least one row and one column', () => {
    const workbook = new TestWorkbook().do(deleteLines('row', 1, 1000), deleteLines('col', 1, 26))
    expect(sizeOf(workbook)).toEqual({ rows: 1, cols: 1 })
  })

  it('comes back with undo of the delete and goes again with redo', () => {
    const workbook = new TestWorkbook()
    const undo = undoOf(workbook, deleteLines('row', 998, 3))
    expect(sizeOf(workbook).rows).toBe(997)
    workbook.do(...undo)
    expect(sizeOf(workbook).rows).toBe(1000)
    workbook.do(deleteLines('row', 998, 3))
    expect(sizeOf(workbook).rows).toBe(997)
  })

  it('does not change for rows deleted below its end', () => {
    const workbook = new TestWorkbook().do(extent(10, 26, { rows: 1000, cols: 26 }))
    expect(sizeOf(workbook).rows).toBe(10)
    workbook.do(deleteLines('row', 995, 2))
    expect(sizeOf(workbook).rows).toBe(10)
  })

  it('grows by the rows inserted inside it, and undo of the insert takes them away', () => {
    const insert: Step = { op: 'insert', sheet: MAIN, axis: 'row', ids: [7, 1, 2], before: '0.5' }
    const workbook = new TestWorkbook().do(insert)
    expect(sizeOf(workbook).rows).toBe(1002)
    workbook.do({ op: 'delete', sheet: MAIN, axis: 'row', ids: [[7, 1, 2]] })
    expect(sizeOf(workbook).rows).toBe(1000)
  })

  it('does not grow for rows inserted below its end', () => {
    const workbook = new TestWorkbook().do(extent(10, 26, { rows: 1000, cols: 26 }))
    workbook.do({ op: 'insert', sheet: MAIN, axis: 'row', ids: [7, 1, 2], before: '0.995' })
    expect(sizeOf(workbook).rows).toBe(10)
  })

  it('grows by what a page added, also after someone else deleted rows', () => {
    const workbook = new TestWorkbook().do(deleteLines('row', 1, 5))
    const [result] = workbook.apply({ ops: [extent(2000, 26, { rows: 1000, cols: 26 })] })
    expect(result?.status).toBe('write')
    expect(sizeOf(workbook)).toEqual({ rows: 1995, cols: 26 })
    expect(sizeOf(workbook.reopened())).toEqual({ rows: 1995, cols: 26 })
  })

  it('takes back a growth with its undo, also after a delete', () => {
    const workbook = new TestWorkbook()
    const [result] = workbook.apply({ ops: [extent(2000, 30, { rows: 1000, cols: 26 })] })
    workbook.do(deleteLines('row', 1, 4))
    const was = result?.status === 'write' ? result.was : undefined
    workbook.do({ ...extent(0, 0), value: was ?? null, before: { rows: 2000, cols: 30 } })
    expect(sizeOf(workbook)).toEqual({ rows: 996, cols: 26 })
  })

  it('never hides a filled cell', () => {
    const workbook = new TestWorkbook().do(deleteLines('row', 1, 990), deleteLines('col', 1, 20))
    workbook.do({ op: 'set', sheet: MAIN, cells: [['0.1000', '0.26', 'x', null, null]] })
    expect(sizeOf(workbook)).toEqual({ rows: 10, cols: 6 })
    workbook.do(extent(3, 2, { rows: 10, cols: 6 }))
    expect(sizeOf(workbook)).toEqual({ rows: 10, cols: 6 })
  })

  it('is left as it was when unsent steps are taken back', () => {
    const workbook = new TestWorkbook()
    const { takeBack } = workbook.try([deleteLines('row', 1, 3)])
    expect(sizeOf(workbook).rows).toBe(997)
    takeBack()
    expect(sizeOf(workbook).rows).toBe(1000)
  })
})
