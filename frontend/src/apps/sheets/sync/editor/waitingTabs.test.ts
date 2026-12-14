import { describe, expect, it, vi } from 'vitest'

import { command, openEditor, settle, Sheet, shownIn, type } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

describe('a tab added while an earlier change saves', { timeout: 20_000 }, () => {
  it('keeps the tab and its cells after the earlier change is saved', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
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
    await type(ann, { A1: 'first' })
    await settle()
    ann.sync.dispatch(command('addSheet', { name: 'Sales' }))
    await settle()
    expect(ann.client.sheets).toEqual(['Main', 'Data', 'Sales'])
    confirm()
    await settle()
    expect(ann.client.sheets).toEqual(['Main', 'Data', 'Sales'])
    await type(ann, { A1: 'kept' }, 'Sales')
    await settle(200)
    expect(ann.client.sheets).toEqual(['Main', 'Data', 'Sales'])
    expect(await shownIn(ann, 'Sales')).toEqual({ A1: 'kept' })

    const ben = await openEditor(sheet, 'ben')
    await settle()
    expect(ben.client.sheets).toEqual(['Main', 'Data', 'Sales'])
    expect(await shownIn(ben, 'Sales')).toEqual({ A1: 'kept' })
  })
})
