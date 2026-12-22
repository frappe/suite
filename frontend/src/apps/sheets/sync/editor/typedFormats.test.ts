import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { useSplitText } from '../../components/SheetEditor/useSplitText.js'
import { MAIN, openBook, seen, type Book } from './test-book'
import { openEditor, settle, Sheet, type Editor } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

interface Editors {
  sheet: Sheet
  ann: Book
  ben: Editor
}

async function editors(): Promise<Editors> {
  const sheet = new Sheet()
  const ann = await openBook(sheet, 'ann', 'mdy')
  const ben = await openEditor(sheet, 'ben', 'mdy')
  return { sheet, ann, ben }
}

async function everywhere({ sheet, ann, ben }: Editors) {
  await settle()
  const reopened = await openEditor(sheet, 'cas', 'mdy')
  return [await seen(ann.editor), await seen(ben), await seen(reopened)]
}

const thrice = (expected: Record<string, string>) => [expected, expected, expected]

const typedOne = async (ann: Book, id: string, text: string, isTypedOver = false) =>
  ann.type({ [id]: text }, isTypedOver)

const inputAt = (ann: Book, id: string): string => ann.book.inputAt(id, MAIN) ?? ''

describe('on the new sync, a typed $5, 50% or date', { timeout: 20_000 }, () => {
  it('stays after the cell is opened and left as it was, here, in a second editor and after opening again', async () => {
    const all = await editors()
    const { ann } = all
    const typed = {
      A1: '50%',
      A2: '$5',
      A3: '1/15/2026',
      A4: '-12.50%',
      A5: '₹1,234.50',
      A6: '7€',
      A7: '1,234',
    }
    for (const [id, text] of Object.entries(typed)) await typedOne(ann, id, text)
    await vi.waitFor(() => expect(inputAt(ann, 'A1')).toBe('0.5'))
    for (const id of Object.keys(typed)) await typedOne(ann, id, inputAt(ann, id))
    expect(await everywhere(all)).toEqual(thrice(typed))
  })

  it('keeps its format when a new number is typed over it', async () => {
    const all = await editors()
    const { ann } = all
    await typedOne(ann, 'A1', '50%')
    await typedOne(ann, 'A2', '$5')
    await typedOne(ann, 'A3', '₹5.50')
    await typedOne(ann, 'A1', '0.6')
    await typedOne(ann, 'A2', '1234.5')
    await typedOne(ann, 'A3', '-7')
    expect(await everywhere(all)).toEqual(thrice({ A1: '60%', A2: '$1,234.50', A3: '-₹7.00' }))
  })

  it('is not read into a large plain number', async () => {
    const { ann } = await editors()
    await typedOne(ann, 'A1', '919876543210')
    await typedOne(ann, 'A1', '42')
    expect(await seen(ann.editor)).toEqual({ A1: '42' })
  })

  it('stays when a number is replaced or pasted over it, and text stays text', async () => {
    const all = await editors()
    const { ann } = all
    await typedOne(ann, 'A1', '$5')
    await typedOne(ann, 'A2', "'$5")
    await ann.book.overwriteInputs(MAIN, { A1: '7', A2: '7', A3: '7' })
    await ann.sync.commit()
    expect(await everywhere(all)).toEqual(thrice({ A1: '$7', A2: '7', A3: '7' }))
  })

  it('is found in a selection that reaches past the data, or misses it', async () => {
    const { ann } = await editors()
    await typedOne(ann, 'A1', '$5')
    const column = ann.rect(0, 0, 99999, 0)
    expect(await ann.book.readUsedFormats(column, MAIN)).toEqual({ A1: '$#,##0' })
    expect(await ann.book.readUsedFormats({ ...column, c0: 3, c1: 3 }, MAIN)).toEqual({})
  })

  it('moves with its row in a sort, and leaves nothing behind', async () => {
    const all = await editors()
    const { ann } = all
    await ann.type({ A1: '3', B1: '15%', A2: '2', B2: '7', A3: '1', B3: '2026-01-15' })
    await settle()
    await ann.sortFilter().sortRows(ann.rect(0, 0, 2, 1), 0, 'asc', MAIN)
    expect(await everywhere(all)).toEqual(
      thrice({
        A1: '1',
        B1: '2026-01-15',
        A2: '2',
        B2: '7',
        A3: '3',
        B3: '15%',
      }),
    )
  })
})

describe(
  'on the new sync, a date shown as 25/12/2026 and a number with more than 15 digits',
  {
    timeout: 20_000,
  },
  () => {
    const shown = {
      A1: '25/12/2026',
      B1: '25/12/2026',
      C1: 'TRUE',
      A2: '1.23457E+15',
      B2: '1.23457E+15',
      C2: '1234567890123456',
      A3: '0.3',
      B3: '0.3',
      D3: '55.511151231',
    }

    async function copiedAfterEdit() {
      const all = await editors()
      const { ann } = all
      ann.stores.formats.set('A1', { numberFormat: 'date:dmy' }, MAIN)
      const typed = { A1: '12/25/2026', A2: '1234567890123456', A3: '0.30000000000000004' }
      for (const [id, text] of Object.entries(typed)) await typedOne(ann, id, text)
      await vi.waitFor(() => expect(inputAt(ann, 'A3')).toBeTruthy())
      for (const id of Object.keys(typed)) await typedOne(ann, id, inputAt(ann, id))
      const clipboard = ann.clipboard()
      await clipboard.copy(ann.rect(0, 0, 2, 0))
      await clipboard.paste('B1')
      await ann.sync.commit()
      await ann.type({
        C1: '=ISNUMBER(B1)',
        C2: '=B2&""',
        C3: '=(B3-0.3)*1E+18',
        D3: '=(A3-0.3)*1E+18',
      })
      await settle()
      return all
    }

    it('keep their value when left as they were, copied and opened again', async () => {
      const all = await copiedAfterEdit()
      const { C3: pasted, ...rest } = await seen(all.ann.editor)
      expect(rest).toEqual(shown)
      expect(await everywhere(all)).toEqual(thrice({ ...shown, C3: pasted ?? '' }))
    })

    it.fails(
      'keep every digit of 0.30000000000000004 when pasted (new sync: the paste writes 0.3)',
      async () => {
        const all = await copiedAfterEdit()
        expect(await everywhere(all)).toEqual(thrice({ ...shown, C3: '55.511151231' }))
      },
    )
  },
)

describe(
  'on the new sync, a number typed in a cell that shows percent',
  { timeout: 20_000 },
  () => {
    it('is a percentage, also in an empty cell', async () => {
      const all = await editors()
      const { ann } = all
      const percent = (id: string) =>
        ann.stores.formats.set(id, { numberFormat: 'percentage:0' }, MAIN)
      for (const id of ['B1', 'B2']) percent(id)
      await typedOne(ann, 'A1', '15%')
      await typedOne(ann, 'A2', '15%')
      await typedOne(ann, 'B1', '0.15')
      await typedOne(ann, 'A1', '20', true)
      await typedOne(ann, 'A2', '0.2', true)
      await typedOne(ann, 'A3', '15%')
      await typedOne(ann, 'A3', '20')
      await typedOne(ann, 'A4', '=1/2')
      await typedOne(ann, 'B3', '20')
      for (const id of ['A4', 'B3']) percent(id)
      await typedOne(ann, 'A4', '20')
      await typedOne(ann, 'B3', '20', true)
      await typedOne(ann, 'B1', '20', true)
      await typedOne(ann, 'B2', '-7')
      expect(await everywhere(all)).toEqual(
        thrice({
          A1: '20%',
          A2: '20%',
          A3: '20%',
          A4: '20%',
          B1: '20%',
          B2: '-7%',
          B3: '20%',
        }),
      )
    })

    it('is a fraction when the cell is opened and its 1.5 is edited', async () => {
      const { ann } = await editors()
      await typedOne(ann, 'A1', '150%')
      await typedOne(ann, 'A1', '1.6')
      expect(await seen(ann.editor)).toEqual({ A1: '160%' })
    })
  },
)

describe('on the new sync, split text to columns', { timeout: 20_000 }, () => {
  it('leaves typed formats as they were when it is cancelled', async () => {
    const all = await editors()
    const { ann } = all
    const typed = { A1: 'a,b', B1: '50%', A2: '$5', A3: '1,234', B3: 'x,y', C3: '$7' }
    for (const [id, text] of Object.entries(typed)) await typedOne(ann, id, text)
    const split = useSplitText(
      fromPartial({
        readTyped: ann.book.readTyped,
        writeInputs: ann.book.writeInputs,
        getGrid: () => ({ getSelection: () => ann.rect(0, 0, 2, 1) }),
        contextMenu: { open: true },
        currentSheet: ref(MAIN),
        pushEditOp: () => {},
      }),
    )
    split.doSplitTextToColumns()
    await vi.waitFor(() => expect(split.splitText.current).toBeTruthy())
    await ann.sync.commit()
    expect(await seen(ann.editor)).toEqual({
      A1: 'a',
      B1: '50%',
      A2: '$5',
      A3: '1,234',
      B3: 'x',
      C3: 'y',
    })
    split.onSplitCancel()
    await ann.sync.commit()
    expect(await everywhere(all)).toEqual(thrice(typed))
  })
})
