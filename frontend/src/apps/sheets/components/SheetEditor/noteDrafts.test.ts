import { describe, expect, it } from 'vitest'

import { createNoteDrafts } from './noteDrafts'

describe('unsent note text', () => {
  it('comes back when the same cell opens its note again', () => {
    const drafts = createNoteDrafts()
    drafts.keep('Sheet1', 'A1', 'check Q3 totals')
    expect(drafts.take('Sheet1', 'A1')).toBe('check Q3 totals')
  })

  it('is gone once it was sent or cleared', () => {
    const drafts = createNoteDrafts()
    drafts.keep('Sheet1', 'A1', 'check Q3 totals')
    drafts.keep('Sheet1', 'A1', '')
    expect(drafts.take('Sheet1', 'A1')).toBe('')
    drafts.keep('Sheet1', 'A1', '   ')
    expect(drafts.take('Sheet1', 'A1')).toBe('')
  })

  it('belongs to one cell on one sheet', () => {
    const drafts = createNoteDrafts()
    drafts.keep('Sheet1', 'A1', 'first')
    expect(drafts.take('Sheet1', 'B1')).toBe('')
    expect(drafts.take('Sheet2', 'A1')).toBe('')
  })
})
