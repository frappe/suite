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

  it('opens the restored sheet when undo comes before the server confirms the delete', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
    let confirm = () => {}
    const confirmed = new Promise<void>((resolve) => (confirm = resolve))
    const request = sheet.request.bind(sheet)
    sheet.request = async (asked) => {
      if (asked.address === 'push') await confirmed
      return request(asked)
    }
    ann.sync.dispatch(command('deleteSheet', { sheet: 'Data' }))
    const undoing = ann.sync.undo()
    await settle()
    confirm()
    const undone = await undoing
    expect(ann.client.sheets).toEqual(['Main', 'Data'])
    expect(undone.selection).toEqual({ sheet: 'Data', r0: 0, c0: 0, r1: 0, c1: 0 })
  })
})
