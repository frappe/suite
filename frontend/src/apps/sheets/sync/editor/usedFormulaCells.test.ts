import { describe, expect, it, vi } from 'vitest'

import { openEditor, settle, Sheet, type } from './test-editors'

vi.mock('frappe-ui', () => ({ toast: { info: vi.fn(), warning: vi.fn() } }))

describe('the used cells of a tab', { timeout: 20_000 }, () => {
  it('lists its formula cells too', async () => {
    const ann = await openEditor(new Sheet(), 'ann')
    await type(ann, { A1: 'a', B2: '=A1', C3: '=1+1' })
    await settle()
    expect(await ann.client.usedAndFormulaCells({ sheet: 'Main' })).toEqual({
      cells: [1, 1, 2, 2, 3, 3],
      formulas: [2, 2, 3, 3],
    })
  })

  it('reports a watched formula cell once what it shows changes', async () => {
    const ann = await openEditor(new Sheet(), 'ann')
    await type(ann, { A1: 'a', B1: '=A1' })
    await settle()
    const changed = (cells?: number[]) =>
      ann.client.changedDisplays({ sheet: 'Main', ...(cells && { cells }) })
    expect(await changed([1, 2])).toEqual({ cells: [1, 2] })
    expect(await changed()).toEqual({ cells: [] })
    await type(ann, { A1: 'a much longer value' })
    await settle()
    expect(await changed()).toEqual({ cells: [1, 2] })
  })
})
