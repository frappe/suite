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

  it('does not open a tab that someone else adds while the undo waits for the server', async () => {
    const sheet = new Sheet()
    const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
    let confirm = () => {}
    const confirmed = new Promise<void>((resolve) => (confirm = resolve))
    const request = sheet.request.bind(sheet)
    let isHeld = true
    sheet.request = async (asked) => {
      if (asked.address === 'push' && isHeld) {
        isHeld = false
        await confirmed
      }
      return request(asked)
    }
    ann.sync.dispatch(command('deleteSheet', { sheet: 'Data' }))
    const undoing = ann.sync.undo()
    await settle()
    ben.sync.dispatch(command('addSheet', { name: 'Plan' }))
    await ben.sync.commit()
    await settle()
    expect(ann.client.sheets).toContain('Plan')
    confirm()
    const undone = await undoing
    await settle()
    expect(ann.client.sheets).toEqual(['Main', 'Data', 'Plan'])
    expect(undone.selection).toEqual({ sheet: 'Data', r0: 0, c0: 0, r1: 0, c1: 0 })
  })

  it('stays on the tab when an undo brings back deleted rows', async () => {
    const ann = await openEditor(new Sheet(), 'ann')
    await ann.sync.server?.arrange({ type: 'deleteRows', sheet: 'Main', at: 1, count: 3 })
    await settle()
    const undone = await ann.sync.undo()
    await settle()
    expect(undone.selection ?? null).toBeNull()
  })
})
