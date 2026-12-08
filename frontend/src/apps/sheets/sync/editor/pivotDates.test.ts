import { describe, expect, it, vi } from 'vitest'

import { openEditor, settle, Sheet, shownIn } from './test-editors'

vi.mock('frappe-ui', () => ({ toast: { info: vi.fn(), warning: vi.fn() } }))

describe('dates a pivot table shows', { timeout: 20_000 }, () => {
  it.each([
    ['dmy', '25/12/2026'],
    ['mdy', '12/25/2026'],
  ] as const)('are read the way a cell reads them in a %s sheet', async (order, date) => {
    const ann = await openEditor(new Sheet(), 'ann', order)
    const id = ann.stores.pivot.add({
      sourceSheet: 'Data',
      sourceRange: 'A1:B3',
      rows: ['Day'],
      values: [{ field: 'Amount', agg: 'sum' }],
      outputSheet: 'Main',
      anchorRow: 4,
      anchorCol: 0,
    })
    await ann.sync.commit()
    await settle()
    ann.sync.showPivot(id, [['Day', date, 'Dec/25/2026', 'Tuesday']], () => {})
    await settle()
    expect(await shownIn(ann)).toEqual({
      A5: 'Day',
      B5: '12/25/2026',
      C5: '12/25/2026',
      D5: 'Tuesday',
    })
  })
})
