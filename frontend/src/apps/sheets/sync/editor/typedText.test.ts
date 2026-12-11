import { describe, expect, it, vi } from 'vitest'

import { shownInput, typedInput } from '../../core/date-order'
import { TestWorkbook } from '../test-workbook'
import { openEditor, settle, Sheet, shownIn, type } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

const TYPED = { A1: '25/12/2026', A2: '$7', A3: '20%', A4: '1,234.50' }
const CELLS = Object.keys(TYPED)

const asSeen = (shown: Record<string, string | null>) =>
  Object.fromEntries(
    Object.entries(shown).map(([cell, text]) => [cell, shownInput(text ?? '', 'dmy')]),
  )

describe('typed text on a new-sync sheet', { timeout: 20_000 }, () => {
  it('shows as typed here, after a reload and in a copy of the sheet', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
    const sent = Object.entries(TYPED).map(([cell, text]) => [cell, typedInput(text, 'dmy')])
    await type(ann, Object.fromEntries(sent))
    await settle()
    expect(asSeen(await shownIn(ann))).toEqual(TYPED)
    expect(asSeen(await shownIn(await openEditor(sheet, 'ann')))).toEqual(TYPED)
    const ops = sheet.server.changes(0).flatMap(({ change }) => change.ops)
    const copy = new TestWorkbook().do(...ops).reopened()
    expect(asSeen(Object.fromEntries(CELLS.map((cell) => [cell, copy.shownAt(cell)])))).toEqual(
      TYPED,
    )
  })
})
