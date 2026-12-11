import { describe, expect, it, vi } from 'vitest'

import { openEditor, settle, Sheet, shownIn, type } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

async function two() {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  return { sheet, ann, ben }
}

describe('restoring a version on a new-sync sheet', { timeout: 20_000 }, () => {
  it('shows the version to everyone, and undo does not bring the old contents back', async () => {
    const { ann, ben } = await two()
    await type(ann, { A1: '5', A2: '=A1*2' })
    await settle()
    expect(await ann.sync.restore(1, new Uint8Array())).toEqual({
      isRestored: true,
      message: 'Version restored',
    })
    await settle()
    expect(await shownIn(ann)).toEqual({})
    expect(await shownIn(ben)).toEqual({})
    await ann.sync.undo()
    await settle()
    expect(await shownIn(ann)).toEqual({})
    await type(ben, { B1: '3' })
    await settle()
    expect(await shownIn(ann)).toEqual({ B1: '3' })
  })

  it('says so and keeps the sheet when offline', async () => {
    const { sheet, ann } = await two()
    await type(ann, { A1: '5' })
    await settle()
    sheet.setOnline(false)
    await settle()
    const notice = await ann.sync.restore(1, new Uint8Array())
    expect(notice.isRestored).toBe(false)
    expect(notice.message).toMatch(/offline/)
    expect(await shownIn(ann)).toEqual({ A1: '5' })
  })

  it('says a version from before the move can be copied but not restored', async () => {
    const { sheet, ann } = await two()
    await type(ann, { A1: '5' })
    await settle()
    sheet.ready = { refused: 'old' }
    const notice = await ann.sync.restore(1, new Uint8Array())
    expect(notice.isRestored).toBe(false)
    expect(notice.message).toBe(
      "This version is from before the sheet moved to the new format, so it can't be restored. Make a copy of it instead.",
    )
    expect(await shownIn(ann)).toEqual({ A1: '5' })
  })

  it('says the version is still being prepared, and keeps the sheet', async () => {
    const { sheet, ann } = await two()
    await type(ann, { A1: '5' })
    await settle()
    sheet.ready = { refused: 'preparing' }
    const notice = await ann.sync.restore(1, new Uint8Array())
    expect(notice).toEqual({
      isRestored: false,
      message: 'This version is still being prepared. Try again in a minute.',
    })
    expect(await shownIn(ann)).toEqual({ A1: '5' })
  })
})
