import { describe, expect, it } from 'vitest'

import { createSheetValues } from './sheet-values'

describe('createSheetValues', () => {
  it('follows its sheet through a rename, a duplicate and a delete', () => {
    const colours = createSheetValues<string>()
    colours.set('Budget', '#ef4444')
    colours.renameSheet('Budget', 'Plan')
    colours.duplicateSheet('Plan', 'Plan copy')
    colours.deleteSheet('Plan')
    expect(colours.snapshot()).toEqual({ 'Plan copy': '#ef4444' })
  })

  it('keeps nothing for a sheet whose value is cleared', () => {
    const colours = createSheetValues<string>()
    colours.set('Budget', '#ef4444')
    colours.set('Budget', null)
    expect(colours.snapshot()).toEqual({})
  })
})
