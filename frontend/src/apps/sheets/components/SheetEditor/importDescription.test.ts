import { expect, it } from 'vitest'

import type { ImportNotes } from '../../sync/importWorkbook'
import { importDescription } from './importDescription'

const notes: ImportNotes = {
  source: 'Forecast.xlsx',
  renamed: [['Q1:Q2', 'Q1_Q2']],
  unknown: ['Q1_Q2!A1'],
  unknownCount: 1,
  skipped: 2,
}

it('say what did not come across, in the words of the old banner', () => {
  expect(importDescription(notes)).toBe(
    'Formulas that use functions Sheets does not have show #NAME?: Q1_Q2!A1. ' +
      'Sheet names that are not allowed were changed: Q1:Q2 → Q1_Q2. ' +
      '2 cells outside the grid were left out.',
  )
  expect(importDescription({ ...notes, renamed: [], skipped: 0, unknownCount: 7 })).toBe(
    '7 formulas use functions Sheets does not have and show #NAME?: Q1_Q2!A1 and 6 more.',
  )
})
