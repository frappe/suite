import { describe, expect, it, vi } from 'vitest'

import { openEditor, settle, Sheet, type, type Editor } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

async function two() {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  await type(ann, { Z1: 'first' })
  await settle()
  return { ann, ben }
}

const changesOf = (editor: Editor) => editor.remote.map(({ changedCells }) => changedCells)
const namedCells = (editor: Editor) =>
  editor.remote
    .flatMap(({ changedCells }) => changedCells ?? [])
    .sort((a, b) => a.row - b.row || a.col - b.col)

describe('which cells a received change names', { timeout: 20_000 }, () => {
  it('names the cells someone else typed into', async () => {
    const { ann, ben } = await two()
    ann.remote.length = 0
    await type(ben, { A1: 'one', C3: 'three' })
    await settle()
    expect(ann.remote.length).toBeGreaterThan(0)
    expect(changesOf(ann).every(Array.isArray)).toBe(true)
    expect(namedCells(ann)).toEqual([
      { sheet: 'Main', row: 0, col: 0 },
      { sheet: 'Main', row: 2, col: 2 },
    ])
  })

  it('names none, so everything is refit, when rows move or formats change', async () => {
    const { ann, ben } = await two()
    ann.remote.length = 0
    await ben.sync.server?.arrange({ type: 'insertRows', sheet: 'Main', at: 0, count: 1 })
    await settle()
    expect(changesOf(ann)).toContain(undefined)
    ann.remote.length = 0
    ben.stores.formats.applyToRange(['A1'], { textWrap: 'wrap' }, 'Main')
    await ben.sync.commit()
    await settle()
    expect(changesOf(ann)).toContain(undefined)
  })

  it('still names the cells that arrived while your own edit was on its way', async () => {
    const { ann, ben } = await two()
    let release = () => {}
    ann.delay(new Promise<void>((resolve) => (release = resolve)))
    const typing = type(ann, { E5: 'mine' })
    await settle()
    await type(ben, { B2: 'theirs' })
    await settle()
    ann.remote.length = 0
    release()
    await typing
    await settle()
    expect(namedCells(ann)).toContainEqual({ sheet: 'Main', row: 1, col: 1 })
  })
})
