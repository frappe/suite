import { describe, expect, it, vi } from 'vitest'

import { agentRequest } from './agentRequest'
import { Grid } from './grid'
import { packedFiles } from './nextCopy'
import type { ObjectType, ObjectValue, Step } from './steps'
import { DATA, MAIN, set, TestWorkbook } from './test-workbook'

const put = (type: ObjectType, id: string, value: ObjectValue): Step => ({
  op: 'put',
  sheet: MAIN,
  type,
  id,
  value,
  before: null,
})

function sheet(...ops: Step[]) {
  const workbook = new TestWorkbook().do(
    set({ A1: 'a1', B2: 'b2', C2: 'c2', B3: 'b3', C3: '=B3' }),
    set({ A1: 'notes' }, DATA),
    ...ops,
  )
  return packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
}

const ask = (
  kind: 'read' | 'values' | 'describe',
  more: Record<string, unknown> = {},
  parts = sheet(),
) => agentRequest({ revs: [], kind, ...more }, parts)

describe('agentRequest read of a range', () => {
  it('answers only the cells in the range, from its top left cell', async () => {
    expect(await ask('read', { range: 'Main!B2:C3' })).toEqual({
      sheets: [
        {
          name: 'Main',
          start: 'B2',
          rows: [
            ['b2', 'c2'],
            ['b3', '=B3'],
          ],
        },
      ],
    })
  })

  it('answers one whole sheet when the range names only the sheet', async () => {
    expect(await ask('read', { range: "'Data'" })).toEqual({
      sheets: [{ name: 'Data', start: 'A1', rows: [['notes']] }],
    })
  })

  it('answers whole columns and a values read of a range as shown', async () => {
    expect(await ask('read', { range: 'Main!C:C' })).toEqual({
      sheets: [{ name: 'Main', start: 'C1', rows: [[], ['c2'], ['=B3']] }],
    })
    expect(await ask('values', { range: 'Main!C3' })).toEqual({
      sheets: [{ name: 'Main', start: 'C3', rows: [['b3']] }],
    })
  })

  it('refuses a range it cannot read and a sheet the spreadsheet does not have', async () => {
    expect(await ask('read', { range: 'Main!B2:' })).toEqual({ refused: { reason: 'range' } })
    expect(await ask('read', { range: 'Nope!A1' })).toEqual({
      refused: { reason: 'no_sheet', sheet: 'Nope' },
    })
    expect(await ask('read', { include: ['colours'] })).toEqual({ refused: { reason: 'include' } })
  })

  it('counts every sheet together against the read cap when it has no range', async () => {
    const workbook = new TestWorkbook()
    for (const [client, tab] of [
      [8, MAIN],
      [9, DATA],
    ] as const) {
      workbook.apply({
        ops: [{ op: 'insert', sheet: tab, axis: 'row', ids: [client, 1, 600_000], before: null }],
      })
      const row = workbook.lists.tab(tab)!.rows.at(599_999)!
      workbook.apply({ ops: [{ op: 'set', sheet: tab, cells: [[row, '0.1', 'far', null, null]] }] })
    }
    const far = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
    const one = await ask('read', { range: 'Main', include: 'merges' }, far)

    expect('sheets' in one && one.sheets[0]!.rows).toHaveLength(600_000)
    expect(await ask('read', { include: 'merges' }, far)).toEqual({
      refused: { reason: 'too_large' },
    })
  }, 60_000)
})

describe('agentRequest read with include', () => {
  const looks = () =>
    sheet(
      { op: 'format', sheet: MAIN, ranges: [[[[0, 2, 1]], [[0, 2, 1]]]], set: { bold: true } },
      { op: 'size', sheet: MAIN, axis: 'row', ids: [[0, 2, 1]], set: { size: 40, manual: true } },
      put('merge', '5.1', { range: ['0.1', '0.1', '0.1', '0.2'] }),
      put('freeze', '5.2', { rows: 1 }),
    )

  it('answers formats, sizes, merges and objects of the cells it reads', async () => {
    const answer = await ask(
      'read',
      { range: 'Main!A1:C3', include: 'formats,sizes,merges,objects' },
      looks(),
    )

    expect(answer).toEqual({
      sheets: [
        {
          name: 'Main',
          start: 'A1',
          rows: [['a1'], ['', 'b2', 'c2'], ['', 'b3', '=B3']],
          formats: { B2: { bold: true } },
          sizes: { rows: { '2': { size: 40, manual: true } }, cols: {} },
          merges: ['A1:B1'],
          objects: [{ id: '0.1/freeze', type: 'freeze', value: { rows: 1 } }],
        },
      ],
    })
  })

  it('leaves a read with no range or include as it was', async () => {
    expect(await ask('read', {}, looks())).toEqual({
      sheets: [
        { name: 'Main', rows: [['a1'], ['', 'b2', 'c2'], ['', 'b3', '=B3']] },
        { name: 'Data', rows: [['notes']] },
      ],
    })
  })
})

describe('agentRequest describe', () => {
  it('answers each sheet without its cells', async () => {
    const parts = sheet(
      put('merge', '5.1', { range: ['0.1', '0.1', '0.1', '0.2'] }),
      put('freeze', '5.2', { rows: 1, cols: 2 }),
      put('protectedRange', '5.3', { range: ['0.5', '0.1', '0.6', '0.1'] }),
      put('tabColor', '5.4', { color: '#ff0000' }),
    )

    expect(await ask('describe', {}, parts)).toEqual({
      sheets: [
        {
          name: 'Main',
          used: 'A1:C3',
          frozen: { rows: 1, cols: 2 },
          merges: ['A1:B1'],
          protected: ['A5:A6'],
          locked: false,
          objects: [{ id: '0.1/tabColor', type: 'tabColor' }],
        },
        {
          name: 'Data',
          used: 'A1',
          frozen: { rows: 0, cols: 0 },
          merges: [],
          protected: [],
          locked: false,
          objects: [],
        },
      ],
    })
  })

  it('finds the used range of a 900 by 10 sheet without reading the text of every cell', async () => {
    const cells: Record<string, string> = {}
    for (let r = 2; r <= 901; r++) for (const c of 'BCDEFGHIJK') cells[`${c}${r}`] = `${c}${r}`
    const parts = packedFiles(new TestWorkbook().do(set(cells)).save(1)).map((file) =>
      Buffer.from(file, 'base64'),
    )
    const texts = vi.spyOn(Grid.prototype, 'text')

    const answer = await ask('describe', {}, parts)

    expect(answer).toMatchObject({ sheets: [{ name: 'Main', used: 'B2:K901' }, { used: null }] })
    expect(texts.mock.calls.length).toBeLessThan(500)
    texts.mockRestore()
  })
})

describe('agentRequest whole-sheet read of looks outside the values', () => {
  const read = (...ops: Step[]) => ask('read', { include: 'formats' }, sheet(...ops))
  const formatted = (
    rows: [number, number, number][] | null,
    cols: [number, number, number][] | null,
  ) =>
    ({
      op: 'format',
      sheet: MAIN,
      ranges: [[rows, cols]],
      set: { bold: true, backgroundColor: '#ffff00' },
    }) satisfies Step
  const look = { bold: true, backgroundColor: '#ffff00' }

  it('answers a filled empty column down to the last used row', async () => {
    expect(await read(formatted(null, [[0, 6, 1]]))).toMatchObject({
      sheets: [{ formats: { F1: look, F2: look, F3: look } }, {}],
    })
  })

  it('answers a bold empty row across the used columns', async () => {
    expect(await read(formatted([[0, 6, 1]], null))).toMatchObject({
      sheets: [{ formats: { A6: look, B6: look, C6: look } }, {}],
    })
  })

  it('answers one formatted empty cell past the data', async () => {
    expect(await read(formatted([[0, 8, 1]], [[0, 5, 1]]))).toMatchObject({
      sheets: [{ formats: { E8: look } }, {}],
    })
  })

  it('answers a look far from the values by that cell alone', async () => {
    const answer = await read(formatted([[0, 40, 1]], [[0, 21, 1]]))
    expect('sheets' in answer && Object.keys(answer.sheets[0]!.formats!)).toEqual(['U40'])
  })

  it('leaves a read without formats and a bounded read as they were', async () => {
    const ops = [formatted(null, [[0, 6, 1]])]
    const plain = await ask('read', {}, sheet(...ops))
    expect('sheets' in plain && plain.sheets[0]).not.toHaveProperty('formats')
    expect('sheets' in plain && plain.sheets[0]!.rows).toEqual([
      ['a1'],
      ['', 'b2', 'c2'],
      ['', 'b3', '=B3'],
    ])
    const bounded = await ask('read', { range: 'Main!A1:C3', include: 'formats' }, sheet(...ops))
    expect('sheets' in bounded && bounded.sheets[0]!.formats).toEqual({})
  })
})
