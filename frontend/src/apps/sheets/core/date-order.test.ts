import fs from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@ironcalc/wasm'
import { beforeAll, describe, expect, it } from 'vitest'

import { dateOrderIn, fromDayFirst, toDayFirst } from './date-order'
import { createWorkbook, type Workbook } from './workbook'

const require = createRequire(import.meta.url)

let book: Workbook
beforeAll(() => {
  initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })
  book = createWorkbook()
})

function engine(input: string) {
  const at = { sheet: 'Sheet1', row: 1, col: 1 }
  book.apply({ id: 'a', actor: 'test', ts: 1, type: 'setInput', payload: { ...at, input } })
  return {
    isDate: book.isNumber('Sheet1', 1, 1),
    input: book.getInput('Sheet1', 1, 1),
    shown: book.getDisplayValue('Sheet1', 1, 1),
  }
}

describe('day-first dates', () => {
  it.each([
    ['25/12/2026', '12/25/2026'],
    ['25-12-2026', '12-25-2026'],
    ['25 Dec 2026', '12/25/2026'],
    ['25-Dec-2026', '12/25/2026'],
    ['5 September 2026', '9/5/2026'],
    ['5 Sept 26', '9/5/26'],
    ['3/4/2026', '4/3/2026'],
  ])('%s is the date the engine writes %s', (typed, saved) => {
    expect(fromDayFirst(typed)).toBe(saved)
    expect(engine(saved)).toMatchObject({ isDate: true, shown: saved })
  })

  it.each(['2026-12-25', '2026/12/25', '3.5', '=A1', 'hello', '25 Decks 2026', '3/4', "'hello"])(
    'leaves %s as typed',
    (typed) => {
      expect(fromDayFirst(typed)).toBe(typed)
      expect(toDayFirst(typed)).toBe(typed)
    },
  )

  it('reads the same days as dates as the engine does month first, and text stays text', () => {
    for (const year of ['2026', '2024', '1900', '00', '26', '99']) {
      for (let a = 0; a <= 32; a++) {
        for (let b = 0; b <= 32; b++) {
          const raw = `${a}/${b}/${year}`
          const saved = engine(raw)
          const shown = toDayFirst(saved.input)
          expect(fromDayFirst(shown), raw).toBe(saved.input)
          if (saved.isDate) expect(shown).toBe(`${b}/${a}/${year}`)
          expect(engine(fromDayFirst(`${b}/${a}/${year}`)).isDate, raw).toBe(saved.isDate)
        }
      }
    }
  })
})

describe('the date order of a new sheet', () => {
  it.each(['Asia/Kolkata', 'Asia/Calcutta', 'Europe/London', 'Europe/Paris', 'Australia/Sydney'])(
    'is day first in %s',
    (zone) => expect(dateOrderIn(zone)).toBe('dmy'),
  )
  it.each([
    'America/New_York',
    'America/Indiana/Knox',
    'US/Pacific',
    'Pacific/Honolulu',
    'UTC',
    '',
  ])('is month first in %s', (zone) => expect(dateOrderIn(zone)).toBe('mdy'))
})
