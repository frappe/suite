import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { agentRequest } from './agentRequest'
import type { SavedCopy } from './copy'
import { packedFiles } from './nextCopy'
import type { Change, Step } from './steps'
import { DATA, MAIN, set, TestWorkbook } from './test-workbook'

type Answer = Awaited<ReturnType<typeof agentRequest>>

class Log {
  private readonly copy: SavedCopy
  private readonly changes: Change[] = []

  constructor(readonly head: TestWorkbook) {
    this.copy = head.save(1)
  }

  get rev(): number {
    return 1 + this.changes.length
  }

  person(...ops: Step[]): number {
    this.changes.push({ v: 1, frame: this.rev, ops })
    this.head.do(...ops)
    return this.rev
  }

  ask(steps: unknown, base?: number): Promise<Answer> {
    const parts = [
      ...packedFiles(this.copy).map((file) => Buffer.from(file, 'base64')),
      ...this.changes.map((change) => gzipSync(JSON.stringify(change))),
    ]
    const revs = this.changes.map((_, i) => i + 2)
    const write = { kind: 'steps', steps }
    const request = { revs, kind: 'write' as const, write, browser: 100 + this.rev, isNew: false }
    return agentRequest(base === undefined ? request : { ...request, base }, parts)
  }

  async agent(steps: unknown): Promise<number> {
    return this.landed(await this.ask(steps))
  }

  undo(rev: number): Promise<Answer> {
    return this.ask([{ op: 'undo', rev }], rev - 1)
  }

  async undone(rev: number): Promise<number> {
    return this.landed(await this.undo(rev))
  }

  private landed(answer: Answer): number {
    if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
    const change: Change & { batch: number } = { v: 1, frame: this.rev, batch: 1, ops: answer.ops }
    this.changes.push(change)
    this.head.do(...answer.ops)
    return this.rev
  }
}

const logOf = (cells: Record<string, string> = {}) => new Log(new TestWorkbook().do(set(cells)))
const refused = (answer: Answer) => ('refused' in answer ? answer.refused : answer)
function typed(log: Log, cells: Record<string, string>, sheet = MAIN): Step {
  const tab = log.head.lists.tab(sheet)
  return {
    op: 'set',
    sheet,
    cells: Object.entries(cells).map(([cell, text]) => {
      const [, letter = 'A', digits = '1'] = /^([A-Z])(\d+)$/.exec(cell) ?? []
      const r = tab?.rows.at(Number(digits) - 1) ?? ''
      const c = tab?.cols.at(letter.charCodeAt(0) - 65) ?? ''
      return [r, c, text, null, null]
    }),
  }
}
const texts = (log: Log, cells: string[], sheet = MAIN) =>
  cells.map((cell) => log.head.textAt(cell, sheet))

describe('agent undo: cells', () => {
  it('puts back what the cells held before the agent wrote them', async () => {
    const log = logOf({ A1: 'Item', B1: 'Cost', B2: '12' })
    const rev = await log.agent([
      {
        op: 'set',
        range: 'Main!B1',
        rows: [
          ['Price', 'Tax'],
          [20, '=B2*0.1'],
        ],
      },
    ])
    expect(texts(log, ['B1', 'C1', 'B2', 'C2'])).toEqual(['Price', 'Tax', '20', '=B2*0.1'])

    await log.undone(rev)

    expect(texts(log, ['A1', 'B1', 'C1', 'B2', 'C2'])).toEqual(['Item', 'Cost', '', '12', ''])
  })

  it('is refused, naming the cell, when a person typed in it since', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'set', range: 'Main!A1', rows: [['b', 'c']] }])
    log.person(typed(log, { B1: 'mine' }))

    expect(refused(await log.undo(rev))).toEqual({
      reason: 'undo_changed',
      sheet: 'Main',
      cell: 'B1',
      step: 1,
    })
    expect(texts(log, ['A1', 'B1'])).toEqual(['b', 'mine'])
  })

  it('undoes cells a person moved down since, where they are now', async () => {
    const log = logOf({ A1: 'head', A2: 'old' })
    const rev = await log.agent([{ op: 'set', range: 'Main!A2', rows: [['new']] }])
    log.person({ op: 'insert', sheet: MAIN, axis: 'row', ids: [9, 1, 1], before: '0.1' })
    log.person(typed(log, { C1: 'elsewhere' }))

    await log.undone(rev)

    expect(texts(log, ['A2', 'A3', 'C1'])).toEqual(['head', 'old', 'elsewhere'])
  })

  it('is refused, naming the sheet, when a person deleted the rows it wrote since', async () => {
    const log = logOf({ A1: 'a', A2: 'b' })
    const rev = await log.agent([{ op: 'set', range: 'Main!A2', rows: [['c']] }])
    log.person({ op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]] })

    expect(refused(await log.undo(rev))).toEqual({ reason: 'undo_gone', sheet: 'Main', step: 1 })
  })

  it('is refused as gone, not as changed, when the row of a percent it typed was deleted', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'set', range: 'Main!A2', rows: [['50%']] }])
    log.person({ op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]] })

    expect(refused(await log.undo(rev))).toEqual({ reason: 'undo_gone', sheet: 'Main', step: 1 })
  })

  it('redoes the change when the agent undoes its undo', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'set', range: 'Main!A1', rows: [['b']] }])
    const undo = await log.undone(rev)
    expect(texts(log, ['A1'])).toEqual(['a'])

    await log.undone(undo)

    expect(texts(log, ['A1'])).toEqual(['b'])
  })

  it('is not refused when a person already put the cells back', async () => {
    const log = logOf({ A1: 'a', B1: 'x' })
    const rev = await log.agent([{ op: 'set', range: 'Main!A1', rows: [['b', 'y']] }])
    log.person(set({ A1: 'a' }))

    await log.undone(rev)

    expect(texts(log, ['A1', 'B1'])).toEqual(['a', 'x'])
  })
})

describe('agent undo: looks', () => {
  it('takes off the formats it set and leaves a person’s formats elsewhere', async () => {
    const log = logOf({ A1: 'x', A2: 'y' })
    const rev = await log.agent([
      { op: 'format', range: 'Main!A1:A2', set: { bold: true, numberFormat: '0.00' } },
    ])
    log.person({ op: 'format', sheet: MAIN, ranges: [[[[0, 3, 1]], null]], set: { italic: true } })

    await log.undone(rev)

    expect(log.head.styleAt('A1')).toEqual({})
    expect(log.head.styleAt('A2')).toEqual({})
    expect(log.head.styleAt('A3')).toEqual({ italic: true })
  })

  it('is refused when a person changed a look it set since', async () => {
    const log = logOf({ A1: 'x' })
    const rev = await log.agent([{ op: 'format', range: 'Main!A1', set: { color: '#ff0000' } }])
    log.person({
      op: 'format',
      sheet: MAIN,
      ranges: [[[[0, 1, 1]], [[0, 1, 1]]]],
      set: { color: '#00ff00' },
    })

    expect(refused(await log.undo(rev))).toEqual({ reason: 'undo_looks', sheet: 'Main', step: 1 })
    expect(log.head.styleAt('A1')).toEqual({ color: '#00ff00' })
  })

  it('unmerges a merge it made', async () => {
    const log = logOf({ A1: 'title' })
    const rev = await log.agent([{ op: 'merge', range: 'Main!A1:C1' }])
    expect(log.head.merges(MAIN)).toHaveLength(1)

    await log.undone(rev)

    expect(log.head.merges(MAIN)).toEqual([])
  })
})

describe('agent undo: colour rules, dropdowns and charts', () => {
  it('takes away the rule, dropdown and chart it added, and puts back one it changed', async () => {
    const log = logOf({ A1: 'Month', B1: 'Sales', A2: 'Jan', B2: '10' })
    const first = await log.agent([
      {
        op: 'add_rule',
        range: 'Main!B2:B9',
        condition: { type: 'gt', value: 5 },
        format: { color: '#aa0000' },
      },
    ])
    const [[rule] = ['', 'condFormat', {}]] = log.head.objects(MAIN)
    const rev = await log.agent([
      { op: 'update_rule', id: rule, format: { color: '#00aa00' } },
      { op: 'set_validation', range: 'Main!C2:C3', type: 'checkbox' },
      { op: 'add_chart', type: 'bar', source: 'Main!A1:B2', anchor: 'Main!E2' },
    ])
    const types = () =>
      log.head
        .objects(MAIN)
        .map(([, type]) => type)
        .sort()
    expect(types()).toEqual(['chart', 'condFormat', 'validation', 'validation'])

    await log.undone(rev)

    expect(types()).toEqual(['condFormat'])
    expect(log.head.objects(MAIN)[0]?.[2]).toMatchObject({ format: { color: '#aa0000' } })
    expect(texts(log, ['C2', 'C3'])).toEqual(['', ''])
    await log.undone(first)
    expect(types()).toEqual([])
  })
})

describe('agent undo: rows and columns', () => {
  it('deletes the rows it inserted', async () => {
    const log = logOf({ A1: 'a', A2: 'b' })
    const rev = await log.agent([{ op: 'insert_rows', range: 'Main!2:3' }])
    log.person(set({ C1: 'elsewhere' }))
    expect(texts(log, ['A4'])).toEqual(['b'])

    await log.undone(rev)

    expect(texts(log, ['A1', 'A2', 'C1'])).toEqual(['a', 'b', 'elsewhere'])
  })

  it('can’t undo an insert once a person typed in the new rows', async () => {
    const log = logOf({ A1: 'a', A2: 'b' })
    const rev = await log.agent([{ op: 'insert_rows', range: 'Main!2:2' }])
    log.person(typed(log, { A2: 'typed' }))

    expect(refused(await log.undo(rev))).toEqual({ reason: 'cant_undo', step: 1 })
    expect(texts(log, ['A2', 'A3'])).toEqual(['typed', 'b'])
  })

  it('brings back the columns it deleted, with what was in them', async () => {
    const log = logOf({ A1: '1', B1: '2', C1: '=A1+B1' })
    const rev = await log.agent([{ op: 'delete_cols', range: 'Main!B:B' }])
    expect(texts(log, ['A1', 'C1'])).toEqual(['1', ''])

    await log.undone(rev)

    expect(texts(log, ['A1', 'B1', 'C1'])).toEqual(['1', '2', '=A1+B1'])
    expect(log.head.shownAt('C1')).toBe('3')
  })

  it('puts back the heights and widths it set', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([
      { op: 'height', range: 'Main!2:2', size: 40 },
      { op: 'width', range: 'Main!B:B', size: 200 },
    ])

    await log.undone(rev)

    expect([...log.head.lineSizes(MAIN, 'row'), ...log.head.lineSizes(MAIN, 'col')]).toEqual([])
  })

  it('is refused, naming the column, when a person set the width it set since', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'width', range: 'Main!B:B', size: 200 }])
    log.person({ op: 'size', sheet: MAIN, axis: 'col', ids: [[0, 2, 1]], set: { size: 150 } })

    expect(refused(await log.undo(rev))).toEqual({
      reason: 'undo_size',
      sheet: 'Main',
      cell: 'column B',
      step: 1,
    })
    expect(log.head.lineSizes(MAIN, 'col')).toEqual([['0.2', { size: 150 }]])
  })

  it('is refused, naming the row, when a person set the height it set since', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'height', range: 'Main!2:3', size: 40 }])
    log.person({
      op: 'size',
      sheet: MAIN,
      axis: 'row',
      ids: [[0, 3, 1]],
      set: { size: 60, manual: true },
    })

    expect(refused(await log.undo(rev))).toEqual({
      reason: 'undo_size',
      sheet: 'Main',
      cell: 'row 3',
      step: 1,
    })
    expect(log.head.lineSizes(MAIN, 'row')).toEqual([
      ['0.2', { size: 40, manual: true }],
      ['0.3', { size: 60, manual: true }],
    ])
  })

  it('undoes a hide a person already undid since, as there is nothing of theirs to keep', async () => {
    const log = logOf({ A1: 'a', A2: 'b' })
    const rev = await log.agent([
      { op: 'hide', range: 'Main!2:2' },
      { op: 'set', range: 'Main!A1', rows: [['c']] },
    ])
    log.person({ op: 'size', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]], set: { hidden: null } })

    await log.undone(rev)

    expect(log.head.lineSizes(MAIN, 'row')).toEqual([])
    expect(texts(log, ['A1'])).toEqual(['a'])
  })

  it('is not refused when a person already put the width back', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([
      { op: 'width', range: 'Main!B:B', size: 200 },
      { op: 'set', range: 'Main!B1', rows: [['x']] },
    ])
    log.person({ op: 'size', sheet: MAIN, axis: 'col', ids: [[0, 2, 1]], set: { size: null } })

    await log.undone(rev)

    expect(log.head.lineSizes(MAIN, 'col')).toEqual([])
    expect(texts(log, ['B1'])).toEqual([''])
  })

  it('puts back a height a person changed and set back since', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'height', range: 'Main!2:2', size: 40 }])
    const row2 = { op: 'size', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]] } as const
    log.person({ ...row2, set: { size: 60 } })
    log.person({ ...row2, set: { size: 40 } })

    await log.undone(rev)

    expect(log.head.lineSizes(MAIN, 'row')).toEqual([])
  })

  it('puts back rows it moved', async () => {
    const log = logOf({ A1: 'a', A2: 'b', A3: 'c' })
    const rev = await log.agent([{ op: 'move_rows', range: 'Main!3:3', to: 1 }])
    expect(texts(log, ['A1', 'A2', 'A3'])).toEqual(['c', 'a', 'b'])

    await log.undone(rev)

    expect(texts(log, ['A1', 'A2', 'A3'])).toEqual(['a', 'b', 'c'])
  })
})

describe('agent undo: sort', () => {
  it('puts sorted rows back in their old order', async () => {
    const log = logOf({ A1: 'Item', B1: 'Cost', A2: 'Rent', B2: '1200', A3: 'Food', B3: '300' })
    const rev = await log.agent([
      { op: 'sort', range: 'Main!A1:B3', header: true, by: [{ col: 'B' }] },
    ])
    expect(texts(log, ['A2', 'A3'])).toEqual(['Food', 'Rent'])

    await log.undone(rev)

    expect(texts(log, ['A1', 'A2', 'B2', 'A3', 'B3'])).toEqual([
      'Item',
      'Rent',
      '1200',
      'Food',
      '300',
    ])
  })

  it('can’t undo a sort a person sorted again since', async () => {
    const log = logOf({ A1: 'b', A2: 'a', A3: 'c' })
    const rev = await log.agent([{ op: 'sort', range: 'Main!A1:A3', by: [{ col: 'A' }] }])
    const rows: [number, number, number][] = [[0, 1, 3]]
    log.person({ op: 'sort', sheet: MAIN, rows, cols: null, order: [2, 1, 0] })

    expect(refused(await log.undo(rev))).toEqual({ reason: 'cant_undo', step: 1 })
  })
})

describe('agent undo: tabs', () => {
  it('deletes a tab it added, renames one back and brings back one it deleted', async () => {
    const log = logOf({ A1: 'main' })
    log.person(set({ A1: 'data' }, DATA))
    const added = await log.agent([{ op: 'add_tab', name: 'Notes' }])
    const renamed = await log.agent([{ op: 'rename_tab', sheet: 'Main', name: 'Costs' }])
    const deleted = await log.agent([{ op: 'delete_tab', sheet: 'Data' }])
    const names = () => log.head.lists.live().map(({ name }) => name)
    expect(names()).toEqual(['Costs', 'Notes'])

    await log.undone(deleted)
    await log.undone(renamed)
    await log.undone(added)

    expect(names()).toEqual(['Main', 'Data'])
    expect(texts(log, ['A1'], DATA)).toEqual(['data'])
  })

  it('can’t undo an added tab once a person typed in it', async () => {
    const log = logOf()
    const rev = await log.agent([{ op: 'add_tab', name: 'Notes' }])
    const notes = log.head.lists.named('Notes')?.id ?? ''
    log.person(set({ A1: 'typed' }, notes))

    expect(refused(await log.undo(rev))).toEqual({ reason: 'cant_undo', step: 1 })
  })
})

describe('agent undo: what it takes', () => {
  it('is refused when everything the change did is undone already, so its rev stays the change’s own', async () => {
    const log = logOf({ A1: 'a' })
    const rev = await log.agent([{ op: 'insert_rows', range: 'Main!2:2' }])
    const inserted = log.head.lists.tab(MAIN)?.rows.at(1) ?? ''
    const [browser = 0, first = 0] = inserted.split('.').map(Number)
    log.person({ op: 'delete', sheet: MAIN, axis: 'row', ids: [[browser, first, 1]] })

    expect(refused(await log.undo(rev))).toEqual({ reason: 'undo_nothing', step: 1 })
  })

  it('is refused, writing nothing, when part of the change is undone already and the rest is not', async () => {
    const log = logOf({ A1: 'a', B4: 'old' })
    const rev = await log.agent([
      { op: 'insert_rows', range: 'Main!2:2' },
      { op: 'set', range: 'Main!B5', rows: [['Total']] },
    ])
    const inserted = log.head.lists.tab(MAIN)?.rows.at(1) ?? ''
    const [browser = 0, first = 0] = inserted.split('.').map(Number)
    log.person({ op: 'delete', sheet: MAIN, axis: 'row', ids: [[browser, first, 1]] })

    expect(refused(await log.undo(rev))).toEqual({ reason: 'undo_gone', sheet: 'Main', step: 1 })
    expect(texts(log, ['B4'])).toEqual(['Total'])
  })

  it('can’t undo a change that is not in the log it was given', async () => {
    const log = logOf({ A1: 'a' })
    await log.agent([{ op: 'set', range: 'Main!A1', rows: [['b']] }])

    expect(refused(await log.ask([{ op: 'undo', rev: 9 }], 1))).toEqual({
      reason: 'cant_undo',
      step: 1,
    })
  })
})
