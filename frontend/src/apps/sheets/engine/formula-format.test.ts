import { describe, expect, it } from 'vitest'

import { inheritedNumberFormat } from './formula-format'

const formats = new Map([
  ['Sheet1!B2', 'currency:USD:2'],
  ['Sheet1!C1', 'percentage:1'],
  ['Sheet1!D1', 'date:short'],
  ['Sheet1!D2', 'date:short'],
  ['Sheet1!E1', 'number:3'],
  ["Q1 'Data'!A5", 'currency:EUR:2'],
])
const numberFormatOf = (id: string, sheet: string) => formats.get(`${sheet}!${id}`)
const inherited = (formula: string) => inheritedNumberFormat(formula, 'Sheet1', numberFormatOf)

describe('the number format a formula takes', () => {
  it.each([
    ['=B2*2', 'currency:USD:2'],
    ['=A1+B2', 'currency:USD:2'],
    ['= -$B$2 / 4', 'currency:USD:2'],
    ['=C1*B2', 'percentage:1'],
    ['=SUM(B1:B9)', 'currency:USD:2'],
    ['=sum(A1, E1)*2', 'number:3'],
    ['=_xlfn.AVERAGE(B2:C9)', 'currency:USD:2'],
    ['=SUM(B:B)', 'currency:USD:2'],
    ['=SUM(A:A)', null],
    ['=SUM(E:E)', 'number:3'],
    ["='Q1 ''Data'''!A5*1.5e2", 'currency:EUR:2'],
    ['=D1+7', 'date:short'],
    ['=D2-D1', null],
    ['=D2-D1+1', 'date:short'],
    ['=10/B2', null],
    ['=10/B2*C1', 'percentage:1'],
    ['=LEN(B2)', null],
    ['=LOG10(B2)', null],
    ['=B2&"x"', null],
    ['=B2>1', null],
    ['=B2%', null],
    ['=TRUE+B2', null],
    ['=rate*B2', null],
    ['=1+2', null],
    ['B2', null],
  ])('%s takes %s', (formula, want) => {
    expect(inherited(formula)).toBe(want)
  })

  it('finds another sheet by the name the formula uses', () => {
    const named = (name: string) => (name.toLowerCase() === 'q1 data' ? "Q1 'Data'" : null)
    const at = (formula: string) => inheritedNumberFormat(formula, 'Sheet1', numberFormatOf, named)
    expect(at("='q1 data'!A5")).toBe('currency:EUR:2')
    expect(at('=Gone!A5+B2')).toBe('currency:USD:2')
  })
})
