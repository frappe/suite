import { describe, expect, it } from 'vitest'

import { toggleRefAt } from './formula-ref-toggle.js'

function cycle(value: string, caret = value.length, times = 1) {
  let cur = { value, caret }
  for (let i = 0; i < times; i++) {
    const next = toggleRefAt(cur.value, cur.caret)
    if (!next) return null
    cur = next
  }
  return cur
}

describe('toggleRefAt (F4 while typing a formula)', () => {
  it('cycles A1 → $A$1 → A$1 → $A1 → A1, like Google Sheets and Excel', () => {
    expect(cycle('=A1', 3, 1)).toEqual({ value: '=$A$1', caret: 5 })
    expect(cycle('=A1', 3, 2)).toEqual({ value: '=A$1', caret: 4 })
    expect(cycle('=A1', 3, 3)).toEqual({ value: '=$A1', caret: 4 })
    expect(cycle('=A1', 3, 4)).toEqual({ value: '=A1', caret: 3 })
  })

  it('toggles the reference the caret is in or right after, not the others', () => {
    expect(toggleRefAt('=A1+B2*3', 3)).toEqual({ value: '=$A$1+B2*3', caret: 5 })
    expect(toggleRefAt('=A1+B2*3', 2)).toEqual({ value: '=$A$1+B2*3', caret: 5 })
    expect(toggleRefAt('=A1+B2*3', 6)).toEqual({ value: '=A1+$B$2*3', caret: 8 })
  })

  it('toggles both ends of a range together', () => {
    expect(toggleRefAt('=SUM(A1:B10)', 11)).toEqual({ value: '=SUM($A$1:$B$10)', caret: 15 })
    expect(toggleRefAt('=SUM($A$1:$B$10)', 15)).toEqual({ value: '=SUM(A$1:B$10)', caret: 13 })
  })

  it('keeps a sheet name in front of the reference', () => {
    expect(toggleRefAt("='Q1 2024'!C3", 13)).toEqual({ value: "='Q1 2024'!$C$3", caret: 15 })
    expect(toggleRefAt('=Data!c3', 8)).toEqual({ value: '=Data!$c$3', caret: 10 })
  })

  it('toggles whole-column and whole-row references, like Excel', () => {
    expect(cycle('=SUM(A:B)', 8, 1)).toEqual({ value: '=SUM($A:$B)', caret: 10 })
    expect(cycle('=SUM(A:B)', 8, 2)).toEqual({ value: '=SUM(A:B)', caret: 8 })
    expect(cycle('=SUM(1:3)', 8, 1)).toEqual({ value: '=SUM($1:$3)', caret: 10 })
    expect(cycle('=SUM(1:3)', 8, 2)).toEqual({ value: '=SUM(1:3)', caret: 8 })
    expect(toggleRefAt('=COUNTA(A:A)', 11)).toEqual({ value: '=COUNTA($A:$A)', caret: 13 })
    expect(toggleRefAt('=Data!C:D', 9)).toEqual({ value: '=Data!$C:$D', caret: 11 })
    expect(toggleRefAt('=SUM(10:12)+A1', 6)).toEqual({ value: '=SUM($10:$12)+A1', caret: 12 })
    expect(toggleRefAt('=SUM($A:B)', 9)).toEqual({ value: '=SUM(A:B)', caret: 8 })
  })

  it('still toggles cell ranges next to column ranges', () => {
    expect(toggleRefAt('=SUM(A:A)+B2:C3', 15)).toEqual({ value: '=SUM(A:A)+$B$2:$C$3', caret: 19 })
    expect(toggleRefAt('=SUM($A$1:$B$10)', 15)).toEqual({ value: '=SUM(A$1:B$10)', caret: 13 })
  })

  it('leaves text, function names and anything not a formula alone', () => {
    expect(toggleRefAt('A1', 2)).toBeNull()
    expect(toggleRefAt('="A1"', 4)).toBeNull()
    expect(toggleRefAt("='Q1 2024'!C3", 4)).toBeNull()
    expect(toggleRefAt('=LOG10(5)', 6)).toBeNull()
    expect(toggleRefAt('=SUM(', 5)).toBeNull()
    expect(toggleRefAt('="1:30"', 5)).toBeNull()
    expect(toggleRefAt('="A:B"', 5)).toBeNull()
  })
})
