import { describe, expect, it } from 'vitest'

import { openFast } from './fastFile'
import type { Step } from './steps'
import { MAIN, set, TestWorkbook } from './test-workbook'

const bold: Step = { op: 'format', sheet: MAIN, ranges: [[null, [[0, 2, 1]]]], set: { bold: true } }
const insertRow: Step = { op: 'insert', sheet: MAIN, axis: 'row', ids: [7, 1, 1], before: '0.1' }

function saved() {
  const workbook = new TestWorkbook().do(
    set({
      A1: "'007",
      A2: '03/04/2026',
      A3: '1234567890123456',
      A4: '$7',
      B1: '=A3*2',
      B2: '=A9',
      C1: '=A1:A2',
    }),
    { op: 'format', sheet: MAIN, ranges: [[[[0, 1, 4]], [[0, 1, 1]]]], set: { color: '#ff0000' } },
    bold,
  )
  const copy = workbook.save(4)
  return { workbook, copy, file: workbook.saveFast(copy.head, 1) }
}

describe('opening a sheet from its fast file', () => {
  it('gives the same sheet as the saved copy, also after the next changes', () => {
    const { workbook, copy, file } = saved()
    const fast = new TestWorkbook(openFast(copy.head, file, 1) ?? undefined)
    expect(copy.head.cells).toBe(7)
    const slow = new TestWorkbook(copy)
    const deleteRow: Step = { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 9, 1]] }
    for (const each of [workbook, fast, slow]) each.do(insertRow, deleteRow)
    expect(fast.textAt('A2')).toBe("'007")
    for (const each of [fast, slow]) {
      expect(each.everything()).toEqual(workbook.everything())
      expect(JSON.stringify(each.save(5))).toBe(JSON.stringify(workbook.save(5)))
    }
  })

  it('ignores a file that is missing, damaged, or for another copy or apply version', () => {
    const { workbook, copy, file } = saved()
    const flipped = file.slice()
    flipped.set([(file.at(-9) ?? 0) ^ 1], file.length - 9)
    const longer = file.slice()
    longer.set([(file.at(16) ?? 0) ^ 1], 16)
    const unusable = {
      missing: openFast(copy.head, null, 1),
      empty: openFast(copy.head, new Uint8Array(), 1),
      'another file': openFast(copy.head, new TextEncoder().encode('<html>'.repeat(99)), 1),
      'cut short': openFast(copy.head, file.slice(0, -1), 1),
      'one bit changed': openFast(copy.head, flipped, 1),
      'a wrong length in the header': openFast(copy.head, longer, 1),
      'another rev': openFast({ ...copy.head, rev: 5 }, file, 1),
      'another apply version': openFast(copy.head, file, 2),
    }
    expect(Object.entries(unusable).filter(([, opened]) => opened !== null)).toEqual([])
    const slow = new TestWorkbook(openFast(copy.head, flipped, 1) ?? copy)
    expect(slow.do().everything()).toEqual(workbook.everything())
  })

  it('cannot be written for a copy from before the last change', () => {
    const { workbook, copy } = saved()
    workbook.do(insertRow)
    expect(() => workbook.saveFast(copy.head, 1)).toThrow('The workbook changed')
  })

  it('leaves out what a pivot shows, and keeps showing it in the open sheet', () => {
    const pivot: Step = {
      op: 'put',
      sheet: MAIN,
      type: 'pivot',
      id: 'p',
      value: { range: ['0.20', '0.1', '0.20', '0.1'] },
      before: null,
    }
    const workbook = new TestWorkbook().do(pivot)
    workbook.showPivot('p', [['City', '2024-01-05']])
    expect(workbook.reopenedFast().everything()).toEqual({})
    expect([workbook.shownAt('A20'), workbook.shownAt('B20')]).toEqual(['City', '2024-01-05'])
  })
})
