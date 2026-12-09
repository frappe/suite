import { describe, expect, it, vi } from 'vitest'

import { command, openEditor, settle, Sheet } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

describe('undo of a sheet delete on new sync', { timeout: 20_000 }, () => {
  it('opens the restored sheet, and redo leaves it', async () => {
    const ann = await openEditor(new Sheet(), 'ann')
    ann.sync.dispatch(command('deleteSheet', { sheet: 'Data' }))
    await ann.sync.commit()
    await settle()
    expect(ann.client.sheets).toEqual(['Main'])
    const undone = await ann.sync.undo()
    await settle()
    expect(ann.client.sheets).toEqual(['Main', 'Data'])
    expect(undone.selection).toEqual({ sheet: 'Data', r0: 0, c0: 0, r1: 0, c1: 0 })
    const redone = await ann.sync.redo()
    await settle()
    expect(ann.client.sheets).toEqual(['Main'])
    expect(redone.selection ?? null).toBeNull()
  })
})
