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

it('name the array formulas that kept their last value', () => {
  const plain = { ...notes, renamed: [], unknown: [], unknownCount: 0, skipped: 0 }
  expect(importDescription({ ...plain, arrays: ['Plan!E1'], arrayCount: 1 })).toBe(
    'Array formulas Sheets cannot work out keep their last value: Plan!E1.',
  )
  expect(importDescription({ ...plain, arrays: ['Plan!E1'], arrayCount: 3 })).toBe(
    '3 array formulas Sheets cannot work out keep their last value: Plan!E1 and 2 more.',
  )
})
