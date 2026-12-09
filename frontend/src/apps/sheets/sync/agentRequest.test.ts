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
