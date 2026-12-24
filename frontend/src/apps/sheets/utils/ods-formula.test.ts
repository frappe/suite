import { describe, expect, it } from 'vitest'

import { excelFormula, odsSheetName, sheetRef } from './ods-formula'

describe('excelFormula: OpenFormula references left by the .ods reader', () => {
  it.each([
    ['[$Data.A3]', 'Data!A3'],
    ['(B4-[.$G$1])/[.$G$2]', '(B4-$G$1)/$G$2'],
    ['[$Calculation.B7]*2', 'Calculation!B7*2'],
    ['SUM([$Data.$A$2:.$B$101],1)', 'SUM(Data!$A$2:$B$101,1)'],
    ["[$'90''s Data'.A1]+[$Other.$B$2]", "'90''s Data'!A1+Other!$B$2"],
    ["[$'1.1.1.1'.B3]", "'1.1.1.1'!B3"],
    ['[$Data.A1:$Data.B2]', 'Data!A1:B2'],
    ['[$Jan.A1:$Mar.A1]', "'Jan:Mar'!A1"],
    ['[$Data.A:.B]', 'Data!A:B'],
    ['[.#REF!]', '#REF!'],
    ['[$A1.B2]', "'A1'!B2"],
  ])('%s → %s', (ods, excel) => {
    expect(excelFormula(ods)).toBe(excel)
  })

  it('leaves Excel formulas and text in quotes as they are', () => {
    expect(excelFormula('SUM(A1:B2)*Data!$C$1')).toBe('SUM(A1:B2)*Data!$C$1')
    expect(excelFormula('IF([.A1]>1,"[$Data.A1]","y")')).toBe('IF(A1>1,"[$Data.A1]","y")')
    expect(excelFormula('VLOOKUP(A1,Table1[[#All],[Col]],2)')).toBe(
      'VLOOKUP(A1,Table1[[#All],[Col]],2)',
    )
  })
})

describe('odsSheetName and sheetRef', () => {
  it("reads the characters the .ods reader leaves escaped, and quotes names Excel can't take bare", () => {
    expect(odsSheetName('90&apos;s Data')).toBe("90's Data")
    expect(odsSheetName('Plain')).toBe('Plain')
    expect(odsSheetName('P&amp;L &lt;2026&gt; &quot;Q1&quot;')).toBe('P&L <2026> "Q1"')
    expect(odsSheetName('R&#38;D &#x41;&amp;lt;')).toBe('R&D A&lt;')
    expect(sheetRef('Data')).toBe('Data')
    expect(sheetRef('My Data')).toBe("'My Data'")
    expect(sheetRef('B2')).toBe("'B2'")
  })
})
