import { describe, expect, it } from 'vitest'

import { TestWorkbook } from '../test-workbook'
import { command, openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'

async function shownEverywhere(sheet: Sheet, editors: Editor[], id: string) {
  const shown = []
  for (const editor of [...editors, await openEditor(sheet, `opener${editors.length}`)])
    shown.push((await shownIn(editor))[id])
  const workbook = new TestWorkbook()
  for (const { change } of sheet.server.changes(0)) workbook.do(...change.ops)
  const tab = workbook.lists.live()[0]?.id ?? ''
  for (const opened of [workbook.reopened(), workbook.reopenedFast()])
    shown.push(opened.shownAt(id, tab))
  return shown
}

async function numFmt(editor: Editor, id: string, num_fmt: string) {
  const [, col = '', row = ''] = /^([A-Z])(\d+)$/.exec(id) ?? []
  const at = { r1: Number(row), c1: col.charCodeAt(0) - 64 }
  const range = { ...at, r2: at.r1, c2: at.c1 }
  editor.sync.dispatch(command('setRangeStyle', { sheet: 'Main', range, style: { num_fmt } }))
  await editor.sync.commit()
  await settle()
}

describe('on the new sync, a typed formula takes the format of the first cell it uses', () => {
  it('once: two opens show the same, and a later change to the source does not change it', async () => {
    const sheet = new Sheet()
    const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
    await type(ann, { B1: '$5' })
    await type(ann, { A1: '=B1*2' })
    await settle()
    expect(await shownEverywhere(sheet, [ann, ben], 'A1')).toEqual(Array(5).fill('$10'))
    await numFmt(ann, 'B1', '0.00%')
    expect((await shownIn(ann)).B1).toBe('500.00%')
    expect(await shownEverywhere(sheet, [ann, ben], 'A1')).toEqual(Array(5).fill('$10'))
  })

  it('stays plain after Clear formatting, also after opening again', async () => {
    const sheet = new Sheet()
    const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
    await type(ann, { B1: '15%' })
    await type(ann, { A1: '=B1*2' })
    await settle()
    expect((await shownIn(ann)).A1).toBe('30%')
    await numFmt(ann, 'A1', 'general')
    expect(await shownEverywhere(sheet, [ann, ben], 'A1')).toEqual(Array(5).fill('0.3'))
  })
})
