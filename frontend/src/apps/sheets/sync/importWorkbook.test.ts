import { describe, expect, it } from 'vitest'

import { importNotes, importWorkbook, type ImportedWorkbook } from './importWorkbook'

import './test-workbook'

const file = (sheets: ImportedWorkbook['sheet']['sheets'], source = 'Forecast.xlsx') => ({
  sheet: { v: 2, current: Object.keys(sheets)[0], sheets },
  imported_from: source,
})

const notesOf = (saved: ImportedWorkbook) => importNotes(saved, importWorkbook(saved))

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
})
