import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { agentRequest } from './agentRequest'
import { packedFiles } from './nextCopy'
import type { Step } from './steps'
import { MAIN, set, TestWorkbook } from './test-workbook'

const insertAtTop: Step = { op: 'insert', sheet: MAIN, axis: 'row', ids: [3, 1, 1], before: '0.1' }
const deleteRow2: Step = { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]] }

const put = (type: 'merge' | 'protectedRange', value: { range: string[] }): Step => ({
  op: 'put',
  sheet: MAIN,
  type,
  id: `1.${type}`,
  value,
  before: null,
})

function sheetWith(cells: Record<string, string>) {
  const workbook = new TestWorkbook().do(set(cells))
  const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
  return { workbook, parts }
}

async function writeAfter(cells: Record<string, string>, later: Step[], write: unknown, base = 1) {
  const { workbook, parts } = sheetWith(cells)
  const changes = later.map((op, i) => gzipSync(JSON.stringify({ v: 1, frame: i + 1, ops: [op] })))
  const revs = later.map((_, i) => i + 2)
  const request = { revs, kind: 'write' as const, write, browser: 7, isNew: false, base }
  const answer = await agentRequest(request, [...parts, ...changes])
  workbook.do(...later)
  return { workbook, answer }
}

const cellsWrite = (start: string, rows: unknown[][], sheet = 'Main') => ({
  kind: 'cells',
  sheet,
  start,
  rows,
})

describe('agentRequest write from a known rev', () => {
  it('lands on the row it read when a row was inserted above it since', async () => {
    const { workbook, answer } = await writeAfter(
      { A1: 'a', A2: 'b', A3: 'c' },
      [insertAtTop],
      cellsWrite('B2', [['next to b']]),
    )
    if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
    workbook.do(...answer.ops)

    expect(workbook.textAt('A3')).toBe('b')
    expect(workbook.textAt('B3')).toBe('next to b')
    expect(workbook.textAt('B2')).toBe('')
  })

  it('writes over a formula whose text the insert changed, as no one edited it', async () => {
    const { workbook, answer } = await writeAfter(
      { A1: '1', A2: '=A1*2' },
      [insertAtTop],
      cellsWrite('A2', [['=A1*3']]),
    )
    if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
    workbook.do(...answer.ops)

    expect(workbook.textAt('A3')).toBe('=A2*3')
  })

  it('follows its sheet when the sheet was renamed since', async () => {
    const rename: Step = { op: 'tab', do: 'rename', sheet: MAIN, name: 'Renamed', was: 'Main' }
    const { workbook, answer } = await writeAfter({ A1: 'a' }, [rename], cellsWrite('A2', [['x']]))
    if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
    workbook.do(...answer.ops)

    expect(workbook.textAt('A2')).toBe('x')
  })

  it('is refused, naming the cell, when its row was deleted since', async () => {
    const { answer } = await writeAfter(
      { A1: 'a', A2: 'b', A3: 'c' },
      [deleteRow2],
      cellsWrite('A1', [['x'], ['y']]),
    )

    expect(answer).toEqual({ refused: { reason: 'gone', sheet: 'Main', cell: 'A2' } })
  })

  it('is refused when a row it sizes was deleted since', async () => {
    const { answer } = await writeAfter({ A1: 'a' }, [deleteRow2], {
      kind: 'heights',
      sheet: 'Main',
      start: 2,
      heights: [40],
    })

    expect(answer).toEqual({ refused: { reason: 'gone', sheet: 'Main', cell: 'row 2' } })
  })

  it('is refused when its sheet was deleted since', async () => {
    const remove: Step = { op: 'tab', do: 'delete', sheet: MAIN }
    const { answer } = await writeAfter({ A1: 'a' }, [remove], cellsWrite('A1', [['x']]))

    expect(answer).toEqual({ refused: { reason: 'gone_sheet', sheet: 'Main' } })
  })

  it('is refused, naming the cell, when someone typed in a cell it writes since', async () => {
    const { answer } = await writeAfter(
      { A1: 'a', A2: 'b' },
      [set({ A2: 'typed by a person' })],
      cellsWrite('A1', [['x'], ['y']]),
    )

    expect(answer).toEqual({ refused: { reason: 'changed', sheet: 'Main', cell: 'A2' } })
  })

  it('lands when someone typed the same text it writes', async () => {
    const { workbook, answer } = await writeAfter(
      { A1: 'a' },
      [set({ A1: 'same' })],
      cellsWrite('A1', [['same'], ['new']]),
    )
    if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
    workbook.do(...answer.ops)

    expect([workbook.textAt('A1'), workbook.textAt('A2')]).toEqual(['same', 'new'])
  })

  it('is refused, naming the cell, when a range it writes was protected since', async () => {
    const { answer } = await writeAfter(
      { A1: 'a' },
      [put('protectedRange', { range: ['0.1', '0.1', '0.2', '0.1'] })],
      cellsWrite('A2', [['x']]),
    )

    expect(answer).toEqual({ refused: { reason: 'protected', sheet: 'Main', cell: 'A2' } })
  })

  it('is refused, naming the cell, when a cell it writes was merged into another since', async () => {
    const { answer } = await writeAfter(
      { A1: 'a' },
      [put('merge', { range: ['0.1', '0.1', '0.1', '0.2'] })],
      cellsWrite('A1', [['x', 'y']]),
    )

    expect(answer).toEqual({ refused: { reason: 'merged', sheet: 'Main', cell: 'B1' } })
  })

  it('is refused when it writes the text it read and someone changed that cell since', async () => {
    const { answer } = await writeAfter(
      { A1: 'a', A2: 'b' },
      [set({ A1: 'typed by a person' })],
      cellsWrite('A1', [['a'], ['new']]),
    )

    expect(answer).toEqual({ refused: { reason: 'changed', sheet: 'Main', cell: 'A1' } })
  })

  it('lands when it writes the text it read and no one changed that cell', async () => {
    const { workbook, answer } = await writeAfter(
      { A1: 'a', A2: 'b' },
      [set({ A2: 'typed by a person' })],
      cellsWrite('A1', [['a']]),
    )
    if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
    workbook.do(...answer.ops)

    expect([workbook.textAt('A1'), workbook.textAt('A2')]).toEqual(['a', 'typed by a person'])
  })

  it('is refused when its rev is older than the saved copy it was sent', async () => {
    const { answer } = await writeAfter({ A1: 'a' }, [], cellsWrite('A1', [['x']]), 0)

    expect(answer).toEqual({ refused: { reason: 'old' } })
  })
})
