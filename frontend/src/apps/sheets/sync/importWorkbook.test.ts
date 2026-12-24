import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'

import { importWorkbook, type ImportedWorkbook } from './importWorkbook'

import './test-workbook'

import { SharedWorkbook } from './workbook'

const file = (sheets: ImportedWorkbook['sheet']['sheets'], source = 'Forecast.xlsx') => ({
  sheet: { v: 2, current: Object.keys(sheets)[0], sheets },
  imported_from: source,
})

const imported = (saved: ImportedWorkbook) =>
  importWorkbook(gzipSync(JSON.stringify(saved)), () => {})
const notesOf = (saved: ImportedWorkbook) => imported(saved).notes()

describe('the notes of an import', () => {
  it('name the file, the renamed tabs, the formulas that show #NAME? and the cells left out', () => {
    const saved = file({
      'Q1:Q2': { rows: { '0': ['=NOSUCHFN(1)', '=SUM(1,2)', '=Plan!A1'], '1048576': ['far'] } },
      Plan: { rows: { '2': [null, null, '=ALSONOTHERE()'] } },
    })

    expect(notesOf(saved)).toEqual({
      source: 'Forecast.xlsx',
      renamed: [['Q1:Q2', 'Q1_Q2']],
      unknown: ['Q1_Q2!A1', 'Plan!C3'],
      unknownCount: 2,
      skipped: 1,
    })
  })

  it('list five formulas and count the rest', () => {
    const saved = file({ Sheet: { rows: { '0': Array(7).fill('=NOSUCHFN(1)') } } })

    expect(notesOf(saved)).toMatchObject({
      unknown: ['Sheet!A1', 'Sheet!B1', 'Sheet!C1', 'Sheet!D1', 'Sheet!E1'],
      unknownCount: 7,
    })
  })

  it('are left out for a file with nothing to report, or a sheet that was not imported', () => {
    const plain = file({ Sheet: { rows: { '0': ['a', '=SUM(1,2)'] } } })
    const made = file({ 'Q1:Q2': { rows: { '0': ['=NOSUCHFN(1)'] } } }, '')

    expect([notesOf(plain), notesOf(made)]).toEqual([null, null])
  })

  it('carry where each tab was saved scrolled to, by its new name, and change nothing else', () => {
    const tabs = file({ 'Q1:Q2': { rows: { '0': ['a'] } }, Plan: { rows: { '0': ['b'] } } })
    expect(notesOf({ ...tabs, openAt: { 'Q1:Q2': 'A50', Plan: 'C7' } })).toMatchObject({
      topLeft: { Q1_Q2: 'A50', Plan: 'C7' },
    })
    const active = { openAt: { 'Q1:Q2': 'A50' }, activeAt: { 'Q1:Q2': 'B52', Plan: 'C9' } }
    expect(notesOf({ ...tabs, ...active })).toMatchObject({
      topLeft: { Q1_Q2: 'A50' },
      activeCell: { Q1_Q2: 'B52' },
    })

    const plain = file({ Sheet: { rows: { '0': ['a'] } } })
    const scrolled = { ...plain, openAt: { Sheet: 'A50' } }
    expect(notesOf(scrolled)).toEqual({
      source: 'Forecast.xlsx',
      renamed: [],
      unknown: [],
      unknownCount: 0,
      skipped: 0,
      topLeft: { Sheet: 'A50' },
    })
    expect(imported(scrolled).workbook.save(0)).toEqual(imported(plain).workbook.save(0))
  })

  it('name the array formulas that came in as their last value, by the new tab name', () => {
    const cells = ['A1', 'B1', 'C1', 'D1', 'E1', 'F1']
    const saved = {
      ...file({ 'Q1:Q2': { rows: { '0': ['2', '9'] } }, Plan: { rows: { '0': ['West'] } } }),
      arrayValues: { 'Q1:Q2': ['A1', 'B1'], Plan: cells },
    }

    expect(notesOf(saved)).toMatchObject({
      arrays: ['Q1_Q2!A1', 'Q1_Q2!B1', 'Plan!A1', 'Plan!B1', 'Plan!C1'],
      arrayCount: 8,
    })
    expect(notesOf(file({ Sheet: { rows: { '0': ['a'] } } }))).toBeNull()
  })

  it('skip the calculation for a file without formulas, and keep the rest when it fails', () => {
    const evaluate = vi.spyOn(SharedWorkbook.prototype, 'evaluate')
    notesOf(file({ 'Q1:Q2': { rows: { '0': ['a'] } } }))
    expect(evaluate).not.toHaveBeenCalled()

    evaluate.mockImplementation(() => {
      throw new RangeError('The workbook is too large')
    })
    const notes = notesOf(file({ 'Q1:Q2': { rows: { '0': ['=NOSUCHFN(1)'] } } }))
    evaluate.mockRestore()

    expect(notes).toMatchObject({ renamed: [['Q1:Q2', 'Q1_Q2']], unknown: [], unknownCount: 0 })
  })
})

describe('the styles of an import', () => {
  it('keep the row and column styles, hidden gridlines and the tab colour', () => {
    const { workbook } = imported({
      ...file({ Sheet: { rows: { '0': ['a'] } }, Plain: { rows: { '0': ['b'] } } }),
      formats: {
        Sheet: {
          cells: { A1: { italic: true } },
          rows: { '2': { bold: true } },
          cols: { '3': { bg: '#ffff00' } },
        },
      },
      hiddenGridlines: { Sheet: true },
      tabColors: { Sheet: '#00b050' },
    })

    expect(workbook.style('0.1', '0.1', '0.1')).toEqual({ italic: true })
    expect(workbook.style('0.1', '0.3', '0.1')).toEqual({ bold: true })
    expect(workbook.style('0.1', '0.3', '0.4')).toEqual({ bg: '#ffff00', bold: true })
    expect(workbook.style('0.1', '0.2', '0.4')).toEqual({ bg: '#ffff00' })
    expect(workbook.objects('0.1')).toEqual([
      ['0.1/gridlines', 'gridlines', { hidden: true }],
      ['0.1/tabColor', 'tabColor', { color: '#00b050' }],
    ])
    expect(workbook.objects('0.2')).toEqual([])
  })
})

describe('the rows of an import (L-75)', () => {
  it('leave 1,000 empty rows below a tab past 1,000 rows, up to the last row a sheet has, each one usable', () => {
    const endingAt = (row: number) => ({ rows: { [String(row - 1)]: ['x'] } })
    const { workbook } = imported(
      file({ Big: endingAt(50_000), Small: endingAt(900), Full: endingAt(1_048_000) }),
    )
    const copy = workbook.save(0)
    const reopened = new SharedWorkbook(copy, () => copy)

    for (const opened of [workbook, reopened]) {
      const extents = ['0.1', '0.2', '0.3'].map((tab) => opened.shownExtent(tab).rows)
      expect(extents).toEqual([51_000, 1_000, 1_048_576])
      const lastRows = ['0.1', '0.2', '0.3'].map((tab, i) =>
        opened.lists.tab(tab)!.rows.at(extents[i]! - 1),
      )
      expect(lastRows.every(Boolean)).toBe(true)
    }
  })
})

describe('a one-cell array formula (L-59)', () => {
  const plan = (below: unknown[] = ['2', '5']) => ({
    ...file({
      Plan: {
        rows: {
          '0': ['1', '4', null, '=SUM(A1:A3*B1:B3)', '=A1:A3*2'],
          '1': below,
          '2': ['3', '6'],
        },
      },
    }),
    arrayFallbacks: { Plan: { D1: '32', E1: '2' } },
  })
  const at = (workbook: SharedWorkbook, row: number, col: number) => {
    workbook.evaluate()
    return workbook.cellAt('0.1', row, col)
  }

  it('takes the value Excel saved when its result is a range, so nothing spills below it', () => {
    const { workbook, notes } = imported(plan())

    expect(at(workbook, 0, 4)).toMatchObject({ content: '2', shown: '2' })
    expect([at(workbook, 1, 4)?.shown, at(workbook, 2, 4)?.shown]).toEqual(['', ''])
    expect(notes()).toMatchObject({ arrays: ['Plan!E1'], arrayCount: 1 })
  })

  it('takes it too when the cells below are not empty', () => {
    const { workbook } = imported(plan(['2', '5', null, null, 'kept']))

    expect(at(workbook, 0, 4)).toMatchObject({ content: '2', shown: '2' })
    expect(at(workbook, 1, 4)?.content).toBe('kept')
  })

  it('stays a formula when its result is one value', () => {
    const { workbook } = imported(plan())

    expect(at(workbook, 0, 3)).toMatchObject({ content: '=SUM(A1:A3*B1:B3)', shown: '32' })
  })

  it('skips the calculation when there is no one-cell array formula', () => {
    const evaluate = vi.spyOn(SharedWorkbook.prototype, 'evaluate')
    imported(file({ Plan: { rows: { '0': ['a'] } } }))
    expect(evaluate).not.toHaveBeenCalled()
    evaluate.mockRestore()
  })
})
