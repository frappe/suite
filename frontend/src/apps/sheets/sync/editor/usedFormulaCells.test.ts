import { describe, expect, it, vi } from 'vitest'

import { openEditor, settle, Sheet, type } from './test-editors'

vi.mock('frappe-ui', () => ({ toast: { info: vi.fn(), warning: vi.fn() } }))

describe('the used cells of a tab', { timeout: 20_000 }, () => {
  it('also lists its formula cells when asked', async () => {
    const ann = await openEditor(new Sheet(), 'ann')
    await type(ann, { A1: 'a', B2: '=A1', C3: '=1+1' })
    await settle()
    const read = await ann.client.usedCells({ sheet: 'Main', formulas: true })
    expect(read.cells).toEqual([1, 1, 2, 2, 3, 3])
    expect(read.formulas).toEqual([2, 2, 3, 3])
  })
})
