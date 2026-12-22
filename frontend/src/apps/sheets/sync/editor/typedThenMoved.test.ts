import { describe, expect, it, vi } from 'vitest'

import { command, openEditor, settle, Sheet, shownIn, type } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

describe('an action that types a cell and then moves it', { timeout: 20_000 }, () => {
  it('lands whole and undoes in one step', async () => {
    const sheet = new Sheet()
    const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
    await type(ann, { A1: 'old' })
    await settle()
    ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 1, input: 'typed' }))
    ann.sync.server?.moveCells(
      { sheet: 'Main', r0: 0, c0: 0, r1: 0, c1: 0 },
      { sheet: 'Main', row: 0, col: 1 },
    )
    await ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ B1: 'typed' })
    await ann.sync.undo()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
      expect(await shownIn(editor)).toEqual({ A1: 'old' })
    expect(toast.info).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })
})
