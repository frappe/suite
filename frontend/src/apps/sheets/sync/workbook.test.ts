import { describe, expect, it } from 'vitest'

import { createWorkbook } from '../core/workbook'
import { nextCopy } from './nextCopy'
import type { Step } from './steps'
import { DATA, emptyCopy, MAIN, set, TestWorkbook } from './test-workbook'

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

describe('cell text', () => {
  const typed = ["'007", '0.30000000000000004', '12345678901234567890', '₹500', '$7', '20%']

  it('is what was typed, also after rows move and in a saved copy', () => {
    const cells = Object.fromEntries(typed.map((text, i) => [`A${i + 1}`, text]))
    const workbook = new TestWorkbook().do(set(cells), insertRow('0.1', 1))
    for (const copy of [workbook, workbook.reopened()])
      for (const [i, text] of typed.entries()) expect(copy.textAt(`A${i + 2}`)).toBe(text)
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

  it('a column goes in beside a formula that fills its row, calculated or not', () => {
    const workbook = new TestWorkbook().do(set({ A9: '=1:1*2', A1: '4' }, DATA))
    const insert: Step = { op: 'insert', sheet: DATA, axis: 'col', ids: [7, 1, 1], before: '0.2' }
    const uncalculated = new TestWorkbook(workbook.save(1))
    uncalculated.apply({ ops: [insert] })
    for (const copy of [workbook.do(insert), uncalculated])
      expect(copy.textAt('A9', DATA)).toBe('=1:1*2')
  })

  it('a deleted tab comes back with its contents, and formulas find it under a new name', () => {
    const workbook = new TestWorkbook().do(
      set({ A1: '5' }, DATA),
      set({ A1: '=Data!A1*2', A2: '=Sheet1!A1+Sheet3!A1' }),
    )
    const [restore] = undoOf(workbook, { op: 'tab', do: 'delete', sheet: DATA })
    workbook.do({ op: 'tab', do: 'add', sheet: '7.1', name: 'Other', before: null })
    expect([workbook.textAt('A1'), workbook.textAt('A2')]).toEqual([
      '=#REF!*2',
      '=Sheet1!A1+Sheet3!A1',
    ])
    if (restore?.op === 'restore') workbook.do({ ...restore, name: 'Data (2)' })
    expect([workbook.textAt('A1'), workbook.shownAt('A1')]).toEqual(["='Data (2)'!A1*2", '10'])
  })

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

describe('taking back unsent steps', () => {
  it('leaves exactly what was there', () => {
    const workbook = new TestWorkbook().do(set({ A1: '20%', A2: '=A1*2', A3: "'007" }))
    const before = JSON.stringify(workbook.save(1))
    const { takeBack } = workbook.try([
      set({ A1: 'x', A2: '', A3: '8', B1: 'new' }),
      { op: 'format', sheet: MAIN, ranges: [[null, [[0, 1, 2]]]], set: { bold: true } },
      { op: 'format', sheet: MAIN, ranges: [[[[0, 1, 2]], [[0, 3, 1]]]], set: { color: '#f00' } },
      { op: 'size', sheet: MAIN, axis: 'row', ids: [[0, 1, 2]], set: { size: 60 } },
    ])
    expect(workbook.textAt('A1')).toBe('x')
    takeBack()
    expect(JSON.stringify(workbook.save(1))).toBe(before)
  })
})

describe('a background job', () => {
  it('makes the next saved copy from the last one and the changes since', () => {
    const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
    const changes = [
      { rev: 1, ops: [set({ A1: '5', B1: '=A1*2' })] },
      { rev: 2, ops: [insertRow('0.1', 1)] },
      { rev: 3, ops: [{ op: 'load', rev: 0 }] },
      { rev: 4, ops: [set({ A1: 'after' })] },
    ]
    const copy = nextCopy([encode(emptyCopy), encode(changes.slice(0, 2))])
    expect(copy.head.rev).toBe(2)
    expect(new TestWorkbook(copy).textAt('B2')).toBe('=A2*2')
    const last = nextCopy([encode(copy), encode(changes.slice(2)), encode(emptyCopy)])
    expect(new TestWorkbook(last).everything()).toEqual({ 'Main!A1': ['after', 'after', {}] })
  })
})
