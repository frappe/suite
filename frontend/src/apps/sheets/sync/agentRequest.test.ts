import { describe, expect, it } from 'vitest'

import { agentRequest } from './agentRequest'
import { packedFiles } from './nextCopy'
import { MAIN, TestWorkbook } from './test-workbook'

function partsWith(count: number, lastRow = Math.ceil(count / 20) - 1): Uint8Array[] {
  const workbook = new TestWorkbook()
  workbook.apply({
    ops: [{ op: 'insert', sheet: MAIN, axis: 'row', ids: [9, 1, lastRow + 1], before: null }],
  })
  const tab = workbook.lists.tab(MAIN)!
  const cells: [string, string, string, null, null][] = []
  for (let at = 0; at < count; at++) {
    const row = at === count - 1 ? lastRow : Math.floor(at / 20)
    cells.push([tab.rows.at(row)!, tab.cols.at(at % 20)!, String(at), null, null])
  }
  workbook.apply({ ops: [{ op: 'set', sheet: MAIN, cells }] })
  return packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
}

async function written(workbook: TestWorkbook, write: unknown, isNew = false) {
  const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
  const answer = await agentRequest({ revs: [], kind: 'write', write, browser: 7, isNew }, parts)
  if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
  return workbook.do(...answer.ops)
}

describe('agentRequest write links', () => {
  it('links a typed web address as the editor does, and leaves other text alone', async () => {
    const workbook = await written(new TestWorkbook(), {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [
        ['https://example.com/a?b=1', 'www.frappe.io', 'see https://example.com', '42', '=A1'],
      ],
    })

    expect(workbook.textAt('A1')).toBe('https://example.com/a?b=1')
    expect(workbook.styleAt('A1').hyperlink).toBe('https://example.com/a?b=1')
    expect(workbook.styleAt('B1').hyperlink).toBe('https://www.frappe.io')
    for (const cell of ['C1', 'D1', 'E1']) expect(workbook.styleAt(cell).hyperlink).toBeUndefined()
  })

  it('links a web address in a new sheet and in rows added past the last line', async () => {
    const workbook = await written(new TestWorkbook(), {
      kind: 'sheets',
      sheets: [{ name: 'Links', rows: [['https://example.com']] }],
    })
    const tab = workbook.lists.named('Links')!
    const linkAt = (row: number) =>
      workbook.style(tab.id, tab.rows.at(row)!, tab.cols.at(0)!).hyperlink

    expect(linkAt(0)).toBe('https://example.com')

    await written(workbook, {
      kind: 'cells',
      sheet: 'Links',
      start: 'A1001',
      rows: [['https://frappe.io']],
    })
    expect(linkAt(1000)).toBe('https://frappe.io')
  })

  it('drops the link when other text replaces a linked address, as the editor does', async () => {
    const workbook = await written(new TestWorkbook(), {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [['https://example.com', 'https://example.com']],
    })
    await written(workbook, {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [['plain text', 'https://frappe.io']],
    })

    expect(workbook.styleAt('A1').hyperlink).toBeUndefined()
    expect(workbook.styleAt('B1').hyperlink).toBe('https://frappe.io')
  })

  it('links many cells of one address in one format step', async () => {
    const parts = packedFiles(new TestWorkbook().save(1)).map((file) => Buffer.from(file, 'base64'))
    const write = {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [['https://a.io', 'https://a.io']],
    }
    const answer = await agentRequest(
      { revs: [], kind: 'write', write, browser: 7, isNew: false },
      parts,
    )

    expect('ops' in answer && answer.ops.filter(({ op }) => op === 'format')).toEqual([
      {
        op: 'format',
        sheet: MAIN,
        ranges: [
          [[[0, 1, 1]], [[0, 1, 1]]],
          [[[0, 1, 1]], [[0, 2, 1]]],
        ],
        set: { hyperlink: 'https://a.io' },
      },
    ])
  })
})

describe('agentRequest values', () => {
  it('refuses a sheet over 50,000 values by its size, though its rows are too many to lay out', async () => {
    const parts = partsWith(50_001, 1_000_000)

    expect(await agentRequest({ revs: [], kind: 'values' }, parts)).toEqual({
      refused: { reason: 'too_many_values' },
    })
  }, 60_000)

  it('still answers the values of a sheet of 50,000 values', async () => {
    const answer = await agentRequest({ revs: [], kind: 'values' }, partsWith(50_000))

    expect('sheets' in answer && answer.sheets[0]!.rows[2499]![19]).toBe('49999')
  }, 60_000)
})
