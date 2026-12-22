import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { a1 } from './agentRead'
import { agentRequest } from './agentRequest'
import { packedFiles } from './nextCopy'
import type { Step } from './steps'
import { DATA, MAIN, set, TestWorkbook } from './test-workbook'

type Answer = Awaited<ReturnType<typeof agentRequest>>

async function stepsOn(workbook: TestWorkbook, steps: unknown, later: Step[] = [], base?: number) {
  const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
  const changes = later.map((op, i) => gzipSync(JSON.stringify({ v: 1, frame: i + 1, ops: [op] })))
  const revs = later.map((_, i) => i + 2)
  const write = { kind: 'steps', steps }
  const request = { revs, kind: 'write' as const, write, browser: 7, isNew: false }
  const answer = await agentRequest(base === undefined ? request : { ...request, base }, [
    ...parts,
    ...changes,
  ])
  workbook.do(...later)
  return answer
}

async function applied(workbook: TestWorkbook, steps: unknown, later: Step[] = [], base?: number) {
  const answer = await stepsOn(workbook, steps, later, base)
  if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
  return workbook.do(...answer.ops)
}

const sheetWith = (cells: Record<string, string>) => new TestWorkbook().do(set(cells))
const merges = (workbook: TestWorkbook, sheet = MAIN) => workbook.merges(sheet).map(a1)
const objectsOf = (workbook: TestWorkbook, type: string, sheet = MAIN) =>
  workbook.objects(sheet).filter(([, held]) => held === type)
const refused = (answer: Answer) => ('refused' in answer ? answer.refused : answer)

describe('agent steps: looks', () => {
  it('sets and clears formats on cells, whole columns and whole rows', async () => {
    const workbook = await applied(sheetWith({ A1: 'Item', B1: 'Cost', B2: '12' }), [
      { op: 'format', range: 'Main!A1:B1', set: { bold: true, backgroundColor: '#eeeeee' } },
      { op: 'format', range: 'Main!B:B', set: { numberFormat: '$#,##0.00', align: 'right' } },
      { op: 'format', range: 'Main!3:3', set: { italic: true } },
      {
        op: 'format',
        range: 'Main!A2',
        set: { borderBottom: { style: 'thin', color: '#000000' } },
      },
    ])

    expect(workbook.styleAt('A1')).toEqual({ bold: true, backgroundColor: '#eeeeee' })
    expect(workbook.styleAt('B2')).toEqual({ numberFormat: '$#,##0.00', align: 'right' })
    expect(workbook.styleAt('C3')).toEqual({ italic: true })
    expect(workbook.styleAt('A2')).toEqual({ borderBottom: { style: 'thin', color: '#000000' } })

    await applied(workbook, [
      { op: 'format', range: 'Main!A1:B1', set: { bold: false }, clear: ['backgroundColor'] },
    ])
    expect(workbook.styleAt('A1')).toEqual({})
  })

  it('types values in the same call, as the block write does', async () => {
    const workbook = await applied(new TestWorkbook(), [
      {
        op: 'set',
        range: 'Main!A1',
        rows: [
          ['Item', 'Cost'],
          ['Rent', 1200],
          [null, '=B2*2'],
        ],
      },
      { op: 'format', range: 'Main!A1:B1', set: { bold: true } },
    ])

    expect(workbook.textAt('B2')).toBe('1200')
    expect(workbook.shownAt('B3')).toBe('2400')
    expect(workbook.styleAt('B1')).toEqual({ bold: true })
  })

  it('refuses a format field it does not know, naming the step and the field', async () => {
    const answer = await stepsOn(sheetWith({ A1: 'a' }), [
      { op: 'format', range: 'Main!A1', set: { bold: true } },
      { op: 'format', range: 'Main!A1', set: { blink: true } },
    ])

    expect(refused(answer)).toEqual({ reason: 'step', step: 2, field: 'set.blink' })
  })
})

describe('agent steps: rows and columns', () => {
  it('inserts rows that take the look of the row they push down, as a tab does', async () => {
    const workbook = sheetWith({ A1: 'head', A2: 'body' }).do({
      op: 'format',
      sheet: MAIN,
      ranges: [[[[0, 2, 1]], null]],
      set: { italic: true },
    })
    await applied(workbook, [{ op: 'insert_rows', range: 'Main!2:3' }])

    expect(workbook.textAt('A4')).toBe('body')
    expect(workbook.textAt('A2')).toBe('')
    expect(workbook.styleAt('B2')).toEqual({ italic: true })
  })

  it('inserts columns and keeps formulas pointing at their cells', async () => {
    const workbook = await applied(sheetWith({ A1: '2', B1: '=A1*3' }), [
      { op: 'insert_cols', range: 'Main!B:B' },
    ])

    expect(workbook.textAt('C1')).toBe('=A1*3')
    expect(workbook.shownAt('C1')).toBe('6')
  })

  it('deletes and moves rows and columns', async () => {
    const workbook = await applied(sheetWith({ A1: 'a', A2: 'b', A3: 'c', A4: 'd', B1: 'x' }), [
      { op: 'delete_rows', range: 'Main!2:2' },
      { op: 'move_rows', range: 'Main!3:3', to: 1 },
      { op: 'move_cols', range: 'Main!B:B', to: 'A' },
    ])

    expect([1, 2, 3].map((row) => workbook.textAt(`B${row}`))).toEqual(['d', 'a', 'c'])
    expect(workbook.textAt('A2')).toBe('x')
  })

  it('deletes columns and what is in them', async () => {
    const workbook = await applied(sheetWith({ A1: 'a', B1: 'b', C1: 'c', D1: '=C1' }), [
      { op: 'delete_cols', range: 'Main!B:B' },
    ])

    expect(['A1', 'B1', 'C1'].map((cell) => workbook.textAt(cell))).toEqual(['a', 'c', '=B1'])
  })

  it('refuses a step that names cells where it wants whole rows', async () => {
    const answer = await stepsOn(new TestWorkbook(), [{ op: 'insert_rows', range: 'Main!A2' }])

    expect(refused(answer)).toEqual({ reason: 'step', step: 1, field: 'range' })
  })

  it('sets widths and heights, and hides and shows lines', async () => {
    const workbook = await applied(new TestWorkbook(), [
      { op: 'width', range: 'Main!B:C', size: 140 },
      { op: 'height', range: 'Main!2:2', size: 40 },
      { op: 'hide', range: 'Main!D:D' },
      { op: 'hide', range: 'Main!5:5' },
      { op: 'show', range: 'Main!5:5' },
    ])
    const sizes = (axis: 'row' | 'col') => Object.fromEntries(workbook.lineSizes(MAIN, axis))

    expect(sizes('col')).toEqual({
      '0.2': { size: 140 },
      '0.3': { size: 140 },
      '0.4': { hidden: true },
    })
    expect(sizes('row')['0.2']).toEqual({ size: 40, manual: true })
    expect(sizes('row')['0.5']?.hidden).toBeFalsy()
  })
})

describe('agent steps: merges and freeze', () => {
  it('merges without clearing the covered cells, and a merge over merges replaces them', async () => {
    const workbook = await applied(sheetWith({ A1: 'title', B1: 'kept' }), [
      { op: 'merge', range: 'Main!A1:B1' },
      { op: 'merge', range: 'Main!C1:D2' },
    ])
    expect(merges(workbook).sort()).toEqual(['A1:B1', 'C1:D2'])
    expect(workbook.textAt('B1')).toBe('kept')

    await applied(workbook, [{ op: 'merge', range: 'Main!A1:D1' }])
    expect(merges(workbook)).toEqual(['A1:D1'])

    await applied(workbook, [{ op: 'unmerge', range: 'Main!B1' }])
    expect(merges(workbook)).toEqual([])
  })

  it('refuses a value typed under a merge it made in the same call', async () => {
    const answer = await stepsOn(new TestWorkbook(), [
      { op: 'merge', range: 'Main!A1:B1' },
      { op: 'set', range: 'Main!B1', rows: [['x']] },
    ])

    expect(refused(answer)).toEqual({ reason: 'merged', sheet: 'Main', cell: 'B1', step: 2 })
  })

  it('freezes rows and columns, and unfreezes them', async () => {
    const workbook = await applied(new TestWorkbook(), [
      { op: 'freeze', sheet: 'Main', rows: 1, cols: 2 },
    ])
    expect(objectsOf(workbook, 'freeze').map(([, , value]) => value)).toEqual([
      { rows: 1, cols: 2 },
    ])

    await applied(workbook, [{ op: 'freeze', sheet: 'Main', rows: 0, cols: 0 }])
    expect(objectsOf(workbook, 'freeze')).toEqual([])
  })
})

describe('agent steps: tabs', () => {
  it('adds, renames, moves, duplicates and deletes tabs', async () => {
    const workbook = await applied(sheetWith({ A1: 'main' }), [
      { op: 'add_tab', name: 'Notes', at: 1 },
      { op: 'set', range: 'Notes!A1', rows: [['note']] },
      { op: 'rename_tab', sheet: 'Main', name: 'Costs' },
      { op: 'duplicate_tab', sheet: 'Costs', name: 'Costs copy' },
      { op: 'move_tab', sheet: 'Data', to: 1 },
      { op: 'delete_tab', sheet: 'Notes' },
    ])

    expect(workbook.lists.live().map(({ name }) => name)).toEqual(['Data', 'Costs', 'Costs copy'])
    const copy = workbook.lists.named('Costs copy')?.id ?? ''
    expect(workbook.textAt('A1', copy)).toBe('main')
  })

  it('refuses a taken name and deleting the last sheet', async () => {
    const taken = await stepsOn(new TestWorkbook(), [{ op: 'add_tab', name: 'main' }])
    expect(refused(taken)).toEqual({ reason: 'taken', sheet: 'main', step: 1 })

    const workbook = await applied(new TestWorkbook(), [{ op: 'delete_tab', sheet: 'Data' }])
    const last = await stepsOn(workbook, [{ op: 'delete_tab', sheet: 'Main' }])
    expect(refused(last)).toEqual({ reason: 'last_sheet', sheet: 'Main', step: 1 })
  })
})

describe('agent steps: all or nothing, and protection', () => {
  it('writes nothing when a later step is refused', async () => {
    const answer = await stepsOn(sheetWith({ A1: 'a' }), [
      { op: 'set', range: 'Main!A1', rows: [['changed']] },
      { op: 'rename_tab', sheet: 'Nowhere', name: 'X' },
    ])

    expect(refused(answer)).toEqual({ reason: 'no_sheet', sheet: 'Nowhere', step: 2 })
  })

  it('refuses values and a sort in a protected range, and lets formats and inserts through as a tab does', async () => {
    const workbook = sheetWith({ A1: 'b', A2: 'a' }).do({
      op: 'put',
      sheet: MAIN,
      type: 'protectedRange',
      id: '1.p',
      value: { range: ['0.1', '0.1', '0.2', '0.1'] },
      before: null,
    })
    const typed = await stepsOn(workbook, [{ op: 'set', range: 'Main!A2', rows: [['x']] }])
    expect(refused(typed)).toEqual({ reason: 'protected', sheet: 'Main', cell: 'A2', step: 1 })

    const sorted = await stepsOn(workbook, [
      { op: 'sort', range: 'Main!A1:A2', by: [{ col: 'A' }] },
    ])
    expect(refused(sorted)).toEqual({
      reason: 'protected',
      sheet: 'Main',
      cell: 'A1:A2',
      step: 1,
    })

    await applied(workbook, [
      { op: 'format', range: 'Main!A1:A2', set: { bold: true } },
      { op: 'insert_rows', range: 'Main!1:1' },
    ])
    expect(workbook.styleAt('A2')).toEqual({ bold: true })
  })

  it('refuses a list of no steps or an unknown step', async () => {
    expect(refused(await stepsOn(new TestWorkbook(), []))).toEqual({ reason: 'steps' })
    expect(refused(await stepsOn(new TestWorkbook(), [{ op: 'explode' }]))).toEqual({
      reason: 'step',
      step: 1,
      field: 'op',
    })
    expect(refused(await stepsOn(new TestWorkbook(), [{ op: 'constructor' }]))).toEqual({
      reason: 'step',
      step: 1,
      field: 'op',
    })
    const clear = { op: 'format', range: 'Main!A1', clear: ['toString'] }
    expect(refused(await stepsOn(new TestWorkbook(), [clear]))).toEqual({
      reason: 'step',
      step: 1,
      field: 'clear',
    })
  })
})

describe('agent steps from a known rev', () => {
  const insertAtTop: Step = {
    op: 'insert',
    sheet: MAIN,
    axis: 'row',
    ids: [3, 1, 1],
    before: '0.1',
  }

  it('formats and merges the rows it read when a person inserted a row above since', async () => {
    const workbook = await applied(
      sheetWith({ A1: 'head', A2: 'body' }),
      [
        { op: 'format', range: 'Main!A1', set: { bold: true } },
        { op: 'merge', range: 'Main!A2:B2' },
      ],
      [insertAtTop],
      1,
    )

    expect(workbook.textAt('A2')).toBe('head')
    expect(workbook.styleAt('A2')).toEqual({ bold: true })
    expect(merges(workbook)).toEqual(['A3:B3'])
  })

  it('is refused, naming the row, when a row it formats was deleted since', async () => {
    const deleteRow2: Step = { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]] }
    const answer = await stepsOn(
      sheetWith({ A1: 'a', A2: 'b' }),
      [{ op: 'format', range: 'Main!A1:A3', set: { bold: true } }],
      [deleteRow2],
      1,
    )

    expect(refused(answer)).toEqual({ reason: 'gone', sheet: 'Main', cell: 'row 2', step: 1 })
  })

  it('deletes rows, adds, copies and moves tabs and sorts when a person typed elsewhere since', async () => {
    const workbook = await applied(
      sheetWith({ A1: 'c', A2: 'a', A3: 'b' }),
      [
        { op: 'delete_rows', range: 'Main!2:2' },
        { op: 'add_tab', name: 'New' },
        { op: 'duplicate_tab', sheet: 'Main', name: 'Main copy' },
        { op: 'move_tab', sheet: 'New', to: 1 },
        { op: 'sort', range: 'Main!A1:A2', by: [{ col: 'A' }] },
      ],
      [set({ C5: 'typed by a person' })],
      1,
    )

    const names = workbook.lists.live().map(({ name }) => name)
    expect(names).toEqual(['New', 'Main', 'Main copy', 'Data'])
    expect(['A1', 'A2', 'C4'].map((cell) => workbook.textAt(cell))).toEqual([
      'b',
      'c',
      'typed by a person',
    ])
    const copy = workbook.lists.named('Main copy')?.id ?? ''
    expect(['A1', 'A2'].map((cell) => workbook.textAt(cell, copy))).toEqual(['c', 'b'])
  })

  it('is refused when a name, the last sheet or a protected range is taken since', async () => {
    const renamed: Step = { op: 'tab', do: 'rename', sheet: DATA, name: 'X' }
    const added = await stepsOn(new TestWorkbook(), [{ op: 'add_tab', name: 'x' }], [renamed], 1)
    expect(refused(added)).toEqual({ reason: 'taken', sheet: 'x', step: 1 })

    const deleted: Step = { op: 'tab', do: 'delete', sheet: DATA }
    const last = await stepsOn(
      new TestWorkbook(),
      [{ op: 'delete_tab', sheet: 'Main' }],
      [deleted],
      1,
    )
    expect(refused(last)).toEqual({ reason: 'last_sheet', sheet: 'Main', step: 1 })

    const protectedSince: Step = {
      op: 'put',
      sheet: MAIN,
      type: 'protectedRange',
      id: '3.p',
      value: { range: ['0.1', '0.1', '0.2', '0.1'] },
      before: null,
    }
    const sorted = await stepsOn(
      sheetWith({ A1: 'b', A2: 'a' }),
      [{ op: 'sort', range: 'Main!A1:A2', by: [{ col: 'A' }] }],
      [protectedSince],
      1,
    )
    expect(refused(sorted)).toEqual({ reason: 'protected', sheet: 'Main', cell: 'A1:A2', step: 1 })

    const rowsDeleted: Step = { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 3, 998]] }
    const lines = await stepsOn(
      new TestWorkbook(),
      [{ op: 'delete_rows', range: 'Main!1:2' }],
      [rowsDeleted],
      1,
    )
    expect(refused(lines)).toEqual({ reason: 'last_line', sheet: 'Main', step: 1 })
  })

  it('refuses a sort whose rows a person moved apart around a protected row, as it sorts every row between', async () => {
    const workbook = sheetWith({ A1: 'b', A2: 'a', A4: 'locked' })
    const protectRow4: Step = {
      op: 'put',
      sheet: MAIN,
      type: 'protectedRange',
      id: '3.p',
      value: { range: ['0.4', '0.1', '0.4', '0.1'] },
      before: null,
    }
    const moveRow2: Step = { op: 'move', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]], before: '0.6' }
    const answer = await stepsOn(
      workbook,
      [{ op: 'sort', range: 'Main!A1:A2', by: [{ col: 'A' }] }],
      [protectRow4, moveRow2],
      1,
    )

    expect(refused(answer)).toEqual({ reason: 'protected', sheet: 'Main', cell: 'A1:A5', step: 1 })
  })

  it('is refused when someone typed in a cell it writes since', async () => {
    const answer = await stepsOn(
      sheetWith({ A1: 'a' }),
      [
        { op: 'insert_rows', range: 'Main!1:1' },
        { op: 'set', range: 'Main!A2', rows: [['x']] },
      ],
      [set({ A1: 'typed by a person' })],
      1,
    )

    expect(refused(answer)).toEqual({ reason: 'changed', sheet: 'Main', cell: 'A2', step: 2 })
  })
})

describe('agent steps: sort and filter', () => {
  it('sorts rows under a header by a column, carrying the rows beside it', async () => {
    const workbook = await applied(
      sheetWith({ A1: 'Item', B1: 'Cost', A2: 'Rent', B2: '1200', A3: 'Food', B3: '300' }),
      [{ op: 'sort', range: 'Main!A1:B3', header: true, by: [{ col: 'B', order: 'asc' }] }],
    )

    expect(['A1', 'A2', 'A3'].map((cell) => workbook.textAt(cell))).toEqual([
      'Item',
      'Food',
      'Rent',
    ])
    expect(workbook.textAt('B2')).toBe('300')
  })

  it('sorts whole columns of a sheet with many rows', { timeout: 60_000 }, async () => {
    const workbook = sheetWith({ A1: '2', A2: '1', A3: '0' }).do({
      op: 'insert',
      sheet: MAIN,
      axis: 'row',
      ids: [3, 1, 200_000],
      before: null,
    })
    const answer = await stepsOn(workbook, [{ op: 'sort', range: 'Main!A:A', by: [{ col: 'A' }] }])

    expect(answer).toHaveProperty('ops', [expect.objectContaining({ op: 'sort' })])
  })

  it('sorts what an earlier step of the same call typed', async () => {
    const workbook = await applied(new TestWorkbook(), [
      { op: 'set', range: 'Main!A1', rows: [['c'], ['a'], ['b']] },
      { op: 'sort', range: 'Main!A1:A3', by: [{ col: 'A', order: 'desc' }] },
    ])

    expect(['A1', 'A2', 'A3'].map((cell) => workbook.textAt(cell))).toEqual(['c', 'b', 'a'])
  })

  it('refuses a sort across merged cells, as a tab does', async () => {
    const answer = await stepsOn(sheetWith({ A1: 'b', A2: 'a', A3: 'c' }), [
      { op: 'merge', range: 'Main!A2:A3' },
      { op: 'sort', range: 'Main!A1:A3', by: [{ col: 'A' }] },
    ])

    expect(refused(answer)).toEqual({ reason: 'sort_merged', sheet: 'Main', step: 2 })
  })

  it('refuses a sort by a column outside its range', async () => {
    const answer = await stepsOn(new TestWorkbook(), [
      { op: 'sort', range: 'Main!A1:B3', by: [{ col: 'D' }] },
    ])

    expect(refused(answer)).toEqual({ reason: 'step', step: 1, field: 'by' })
  })

  it('sets a filter with a column rule, and clears it', async () => {
    const workbook = await applied(sheetWith({ A1: 'Item', A2: 'Rent' }), [
      {
        op: 'filter',
        range: 'Main!A1:B3',
        columns: { B: { operator: 'gt', value: 100 } },
      },
    ])
    const [[, , value] = []] = objectsOf(workbook, 'filter')
    expect(value).toEqual({
      range: ['0.1', '0.1', '0.3', '0.2'],
      columns: { '0.2': { operator: 'gt', value: 100 } },
    })

    await applied(workbook, [{ op: 'clear_filter', sheet: 'Main' }])
    expect(objectsOf(workbook, 'filter')).toEqual([])
  })
})

describe('agent steps on another tab', () => {
  it('formats the tab it names, not the first one', async () => {
    const workbook = await applied(new TestWorkbook(), [
      { op: 'format', range: 'Data!A1', set: { bold: true } },
    ])

    expect(workbook.styleAt('A1', DATA)).toEqual({ bold: true })
    expect(workbook.styleAt('A1')).toEqual({})
  })
})

const COL_W = 100
const ROW_H = 26
const HEADER_W = 50
const HEADER_H = 26

describe('agent steps: colour rules', () => {
  it('adds a rule, changes it and removes it, as the editor saves rules', async () => {
    const workbook = await applied(sheetWith({ B1: 'Cost', B2: '120' }), [
      {
        op: 'add_rule',
        range: 'Main!B2:B4',
        condition: { type: 'gt', value: 100 },
        format: { backgroundColor: '#ffcccc' },
      },
    ])
    const [[id, , value] = ['', 'condFormat', {}]] = objectsOf(workbook, 'condFormat')
    expect(id).toMatch(/^[1-9]\d*$/)
    expect(value).toEqual({
      range: ['0.2', '0.2', '0.4', '0.2'],
      order: 0,
      condition: { type: 'gt', value: '100' },
      format: { backgroundColor: '#ffcccc' },
    })

    await applied(workbook, [
      { op: 'update_rule', id, range: 'Main!B2:B9', format: { color: '#990000' } },
    ])
    expect(objectsOf(workbook, 'condFormat')).toEqual([
      [
        id,
        'condFormat',
        {
          range: ['0.2', '0.2', '0.9', '0.2'],
          order: 0,
          condition: { type: 'gt', value: '100' },
          format: { color: '#990000' },
        },
      ],
    ])

    await applied(workbook, [{ op: 'remove_rule', id }])
    expect(objectsOf(workbook, 'condFormat')).toEqual([])
  })

  it('puts a new rule after the ones the sheet has, and covers whole columns to the sheet’s end', async () => {
    const workbook = await applied(new TestWorkbook(), [
      {
        op: 'add_rule',
        range: 'Main!A1:A2',
        condition: { type: 'empty' },
        format: { color: '#111111' },
      },
      {
        op: 'add_rule',
        range: 'Main!C:C',
        kind: 'color-scale',
        scale: { variant: '2color', minColor: '#ffffff', maxColor: '#00aa00' },
      },
    ])
    const rules = objectsOf(workbook, 'condFormat').map(([, , value]) => value)
    const scale = rules.find((rule) => rule.kind === 'color-scale')
    const rows = workbook.lists.tab(MAIN)!.rows

    expect(rules.map((rule) => rule.order).sort((a, b) => Number(a) - Number(b))).toEqual([0, 1])
    expect(scale?.order).toBe(1)
    expect(scale?.range).toEqual(['0.1', '0.3', rows.at(rows.length - 1), '0.3'])
  })

  it('refuses a rule with no look, a bad colour, or an id the sheet does not have', async () => {
    const workbook = new TestWorkbook()
    const cases: [unknown, { field: string }][] = [
      [{ op: 'add_rule', range: 'Main!A1' }, { field: 'condition' }],
      [
        {
          op: 'add_rule',
          range: 'Main!A1',
          condition: { type: 'gt', value: 1 },
          format: { color: 'red' },
        },
        { field: 'format' },
      ],
      [
        { op: 'add_rule', range: 'Main!A1', condition: { type: 'bigger' }, format: {} },
        { field: 'condition' },
      ],
      [{ op: 'remove_rule', id: '42' }, { field: 'id' }],
    ]
    for (const [step, refusal] of cases)
      expect(refused(await stepsOn(workbook, [step]))).toEqual({
        reason: 'step',
        step: 1,
        ...refusal,
      })
  })
})

describe('agent steps: dropdowns', () => {
  it('sets a dropdown on each cell of a range, changes it and clears it', async () => {
    const workbook = await applied(new TestWorkbook(), [
      { op: 'set_validation', range: 'Main!B2:B3', type: 'list', options: ['Open', 'Done'] },
    ])
    const rules = () =>
      objectsOf(workbook, 'validation')
        .map(([, , value]) => value)
        .sort((a, b) => String(a.range?.[0]).localeCompare(String(b.range?.[0])))
    expect(rules()).toEqual([
      {
        range: ['0.2', '0.2', '0.2', '0.2'],
        type: 'list',
        options: ['Open', 'Done'],
        dateOrder: 'mdy',
      },
      {
        range: ['0.3', '0.2', '0.3', '0.2'],
        type: 'list',
        options: ['Open', 'Done'],
        dateOrder: 'mdy',
      },
    ])
    const ids = objectsOf(workbook, 'validation').map(([id]) => id)

    await applied(workbook, [
      {
        op: 'set_validation',
        range: 'Main!B2:B3',
        type: 'list',
        options: ['Open', 'Done', 'Late'],
        colors: { Late: '#ff0000' },
        severity: 'reject',
      },
    ])
    expect(objectsOf(workbook, 'validation').map(([id]) => id)).toEqual(ids)
    expect(rules()[0]).toMatchObject({
      options: ['Open', 'Done', 'Late'],
      colors: { Late: '#ff0000' },
      severity: 'reject',
    })

    await applied(workbook, [{ op: 'clear_validation', range: 'Main!B3' }])
    expect(rules().map(({ range }) => range?.[0])).toEqual(['0.2'])
  })

  it('types FALSE into the blank cells of a checkbox range, as the editor does', async () => {
    const workbook = await applied(sheetWith({ A2: 'TRUE' }), [
      { op: 'set_validation', range: 'Main!A1:A3', type: 'checkbox' },
    ])

    expect(['A1', 'A2', 'A3'].map((cell) => workbook.textAt(cell))).toEqual([
      'FALSE',
      'TRUE',
      'FALSE',
    ])
    expect(objectsOf(workbook, 'validation')).toHaveLength(3)
  })

  it('refuses a list with no options and a number rule with no operator', async () => {
    const workbook = new TestWorkbook()
    for (const [step, field] of [
      [{ op: 'set_validation', range: 'Main!A1', type: 'list' }, 'options'],
      [{ op: 'set_validation', range: 'Main!A1', type: 'number', min: 1 }, 'operator'],
    ] as const)
      expect(refused(await stepsOn(workbook, [step]))).toEqual({ reason: 'step', step: 1, field })
  })
})

describe('agent steps: charts', () => {
  it('adds a chart at an anchor cell, sized in pixels, moves it and removes it', async () => {
    const workbook = await applied(
      sheetWith({ A1: 'Month', B1: 'Sales', A2: 'Jan', B2: '10', A3: 'Feb', B3: '20' }),
      [
        { op: 'width', range: 'Main!B:B', size: 160 },
        {
          op: 'add_chart',
          type: 'bar',
          source: 'Main!A1:B3',
          anchor: 'Main!D2',
          title: 'Sales',
          width: 400,
          height: 300,
        },
      ],
    )
    const [[id, , value] = ['', 'chart', {}]] = objectsOf(workbook, 'chart')
    expect(id).toMatch(/^chart_/)
    expect(value).toEqual({
      chartType: 'bar',
      title: 'Sales',
      hasHeader: true,
      formula: expect.anything(),
      encoding: { x: '0.1', y: ['0.2'] },
      position: { x: HEADER_W + COL_W * 2 + 160, y: HEADER_H + ROW_H, width: 400, height: 300 },
    })

    await applied(workbook, [{ op: 'update_chart', id, anchor: 'Main!A5', type: 'line' }])
    const [[, , moved] = []] = objectsOf(workbook, 'chart')
    expect(moved).toMatchObject({
      chartType: 'line',
      title: 'Sales',
      position: { x: HEADER_W, y: HEADER_H + ROW_H * 4, width: 400, height: 300 },
    })

    await applied(workbook, [{ op: 'remove_chart', id }])
    expect(objectsOf(workbook, 'chart')).toEqual([])
  })

  it('takes the series columns by letter, inside the source', async () => {
    const workbook = await applied(sheetWith({ A1: 'x' }), [
      {
        op: 'add_chart',
        type: 'line',
        source: 'Main!A1:D4',
        anchor: 'Main!F1',
        x: 'B',
        y: ['D', 'C'],
        options: { smooth: true, showLegend: false },
      },
    ])
    const [[, , value] = []] = objectsOf(workbook, 'chart')

    expect(value).toMatchObject({
      encoding: { x: '0.2', y: ['0.4', '0.3'] },
      options: { smooth: true, showLegend: false },
      position: { width: 480, height: 320 },
    })
    const answer = await stepsOn(workbook, [
      { op: 'add_chart', type: 'line', source: 'Main!A1:B4', anchor: 'Main!F1', y: ['E'] },
    ])
    expect(refused(answer)).toEqual({ reason: 'step', step: 1, field: 'y' })
  })
})

describe('agent steps: chart and rule changes that keep the rest', () => {
  it('keeps a chart’s series when only its x column changes', async () => {
    const workbook = await applied(sheetWith({ A1: 'x' }), [
      {
        op: 'add_chart',
        type: 'line',
        source: 'Main!A1:D4',
        anchor: 'Main!F1',
        x: 'B',
        y: ['D', 'C'],
      },
    ])
    const [[id] = ['', 'chart', {}]] = objectsOf(workbook, 'chart')

    await applied(workbook, [{ op: 'update_chart', id, x: 'A' }])

    const [[, , value] = ['', 'chart', {}]] = objectsOf(workbook, 'chart')
    expect(value.encoding).toEqual({ x: '0.1', y: ['0.4', '0.3'] })
  })

  it('changes the colour of a rule whose formula is long', async () => {
    const formula = `=${Array.from({ length: 60 }, (_, at) => `A${at + 1}`).join('+')}>0`
    const workbook = await applied(new TestWorkbook(), [
      {
        op: 'add_rule',
        range: 'Main!B1',
        condition: { type: 'formula', value: formula },
        format: { color: '#111111' },
      },
    ])
    const [[id] = ['', 'condFormat', {}]] = objectsOf(workbook, 'condFormat')

    await applied(workbook, [{ op: 'update_rule', id, format: { color: '#222222' } }])

    const [[, , value] = ['', 'condFormat', {}]] = objectsOf(workbook, 'condFormat')
    expect(value.format).toEqual({ color: '#222222' })
    expect(formula.length).toBeGreaterThan(200)
  })
})

describe('agent steps on rules and charts made in a tab', () => {
  it('changes and reads back a rule saved by the tab’s dialog, with its empty second value', async () => {
    const workbook = sheetWith({ A1: '9' }).do({
      op: 'put',
      sheet: MAIN,
      type: 'condFormat',
      id: '77',
      value: {
        range: ['0.1', '0.1', '0.2', '0.1'],
        order: 0,
        condition: { type: 'gt', value: '5', value2: '' },
        format: { color: '#111111' },
      },
      before: null,
    })

    await applied(workbook, [{ op: 'update_rule', id: '77', format: { color: '#222222' } }])

    const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
    const read = await agentRequest(
      { revs: [], kind: 'read', range: 'Main', include: 'objects' },
      parts,
    )
    const [rule] = 'sheets' in read ? (read.sheets[0]?.objects ?? []) : []
    expect(rule?.value).toEqual({
      condition: { type: 'gt', value: '5' },
      format: { color: '#222222' },
    })
    await applied(workbook, [{ op: 'update_rule', id: '77', ...rule?.value }])
  })

  it('reads a chart resized in a tab to whole pixels', async () => {
    const workbook = await applied(sheetWith({ A1: 'x', B1: 'y' }), [
      { op: 'add_chart', type: 'bar', source: 'Main!A1:B3', anchor: 'Main!D2' },
    ])
    const [[id, , value] = ['', 'chart', {}]] = objectsOf(workbook, 'chart')
    const position = Object.assign({}, value.position, { width: 400.4, height: 300.6 })
    workbook.do({
      op: 'put',
      sheet: MAIN,
      type: 'chart',
      id,
      value: { ...value, position },
      before: value,
    })
    const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))

    const read = await agentRequest(
      { revs: [], kind: 'read', range: 'Main', include: 'objects' },
      parts,
    )

    const [chart] = 'sheets' in read ? (read.sheets[0]?.objects ?? []) : []
    expect(chart?.value).toMatchObject({ width: 400, height: 301 })
  })
})

describe('agent read of colour rules, dropdowns and charts', () => {
  it('shows a chart by its source, series letters and anchor cell, and a rule’s formula as typed', async () => {
    const workbook = await applied(sheetWith({ A1: 'Month', B1: 'Sales' }), [
      {
        op: 'add_chart',
        type: 'bar',
        source: 'Main!A1:B3',
        anchor: 'Main!D2',
        width: 400,
        height: 300,
      },
      {
        op: 'add_rule',
        range: 'Main!A2:A3',
        condition: { type: 'formula', value: '=B2>10' },
        format: { color: '#00aa00' },
      },
      { op: 'set_validation', range: 'Main!C2', type: 'list', options: ['a', 'b'] },
    ])
    const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
    const read = await agentRequest(
      { revs: [], kind: 'read', range: 'Main', include: 'objects' },
      parts,
    )
    const objects = 'sheets' in read ? (read.sheets[0]?.objects ?? []) : []
    const byType = (type: string) => objects.find((one) => one.type === type)

    expect(byType('chart')?.value).toEqual({
      type: 'bar',
      header: true,
      source: 'Main!A1:B3',
      x: 'A',
      y: ['B'],
      anchor: 'Main!D2',
      width: 400,
      height: 300,
    })
    expect(byType('condFormat')).toEqual({
      id: expect.any(String),
      type: 'condFormat',
      range: 'A2:A3',
      value: { condition: { type: 'formula', value: '=B2>10' }, format: { color: '#00aa00' } },
    })
    expect(byType('validation')?.value).toEqual({ type: 'list', options: ['a', 'b'] })
  })

  it('reads values that go back into the update steps as they are', async () => {
    const workbook = await applied(sheetWith({ A1: 'Month', B1: 'Sales' }), [
      {
        op: 'add_rule',
        range: 'Main!B2:B9',
        kind: 'color-scale',
        scale: { minColor: '#ffffff', midColor: '#ffff00', maxColor: '#00aa00' },
      },
      { op: 'add_rule', range: 'Main!C2:C9', kind: 'icon-set', icons: { set: 'arrows3' } },
      { op: 'add_chart', type: 'bar', source: 'Main!A1:B3', anchor: 'Main!D2', title: 'Sales' },
    ])
    const read = async () => {
      const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
      const answer = await agentRequest(
        { revs: [], kind: 'read', range: 'Main', include: 'objects' },
        parts,
      )
      return 'sheets' in answer ? (answer.sheets[0]?.objects ?? []) : []
    }
    const before = await read()

    await applied(
      workbook,
      before.map(({ id, type, value }) => ({
        op: type === 'chart' ? 'update_chart' : 'update_rule',
        id,
        ...value,
      })),
    )

    expect(await read()).toEqual(before)
  })
})
