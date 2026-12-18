import { describe, expect, it, vi } from 'vitest'

import { MAX_FIND_RESULTS } from '../../core/limits'
import { cellId } from '../../utils/cells'
import { TestWorkbook } from '../test-workbook'
import { command, openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'
import { isRecord } from './values'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

const sizeIn = (editor: Editor) => {
  const main = editor.stores.view.snapshot().Main
  return isRecord(main) ? [main.totalRows, main.totalCols] : []
}
const addRows = async (editor: Editor, rows: number) => {
  const views = editor.stores.view.snapshot()
  const main = isRecord(views.Main) ? views.Main : {}
  editor.stores.view.restore({ ...views, Main: { ...main, totalRows: rows } })
  await editor.sync.commit()
}

async function two() {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  return { sheet, ann, ben }
}

describe('two editors on one new-sync sheet', { timeout: 20_000 }, () => {
  it('both see what either of them types, also after opening again', async () => {
    const { sheet, ann, ben } = await two()
    await type(ann, { A1: '5', A2: '=A1*2' })
    await settle()
    await type(ben, { A1: '7' })
    await settle()
    const expected = { A1: '7', A2: '14' }
    expect(await shownIn(ann)).toEqual(expected)
    expect(await shownIn(ben)).toEqual(expected)
    expect(await shownIn(await openEditor(sheet, 'cas'))).toEqual(expected)
  })

  it('a formula keeps its value once the server has confirmed it', async () => {
    const { ann } = await two()
    await type(ann, { A1: '5' })
    await settle()
    await type(ann, { A2: '=A1*2' })
    await settle()
    expect(await shownIn(ann)).toEqual({ A1: '5', A2: '10' })
  })

  it('shares formats, notes and charts, and takes them back with undo', async () => {
    const { ann, ben } = await two()
    ann.stores.formats.applyToRange(['A1', 'B1'], { bold: true }, 'Main')
    ann.stores.comments.addReply('B2', { author: 'a', name: 'A', text: 'Check', ts: 1 }, 'Main')
    const chart = ann.stores.charts.add({
      sourceSheet: 'Main',
      sourceRange: 'A1:B3',
      position: { sheet: 'Main', x: 1, y: 2, width: 3, height: 4 },
    })
    await ann.sync.commit()
    await settle()
    expect(ben.stores.formats.get('B1', 'Main')).toEqual({ bold: true })
    expect(ben.stores.comments.getThread('B2', 'Main')?.thread[0]?.text).toBe('Check')
    expect(ben.stores.charts.get(chart)?.sourceRange).toBe('A1:B3')
    await ann.sync.undo()
    await settle()
    for (const { stores } of [ann, ben]) {
      expect(stores.formats.get('B1', 'Main')).toEqual({})
      expect(stores.comments.getThread('B2', 'Main')).toBeNull()
      expect(stores.charts.list()).toEqual([])
    }
  })

  it('a change to more than 10,000 cells reaches the other editor whole, and undo and redo take all of it', async () => {
    const { ann, ben } = await two()
    const total = MAX_FIND_RESULTS + 1
    const ids = Array.from({ length: total }, (_, i) => cellId(i % 1000, Math.floor(i / 1000)))
    const found = (query: string) =>
      Promise.all(
        [ann, ben].map(
          async ({ client }) =>
            (await client.findCells({ sheet: 'Main', query, all: true })).cells.length,
        ),
      )
    const counts = async () => [await found('north'), await found('nord')]
    const reaches = (north: number, nord: number) =>
      vi.waitFor(
        async () =>
          expect(await counts()).toEqual([
            [north, north],
            [nord, nord],
          ]),
        { timeout: 10_000 },
      )
    await type(ann, Object.fromEntries(ids.map((id) => [id, 'North'])))
    await reaches(total, 0)
    await type(ann, Object.fromEntries(ids.map((id) => [id, 'Nord'])))
    await reaches(0, total)
    await ann.sync.undo()
    await reaches(total, 0)
    await ann.sync.redo()
    await reaches(0, total)
  })

  it('a new tab and what is typed in it arrive together', async () => {
    const { ann, ben } = await two()
    ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
    await type(ann, { A1: 'hello' }, 'Plan')
    await settle()
    expect(ben.client.sheets).toEqual(['Main', 'Data', 'Plan'])
    expect(await shownIn(ben, 'Plan')).toEqual({ A1: 'hello' })
    expect(await shownIn(ann, 'Plan')).toEqual({ A1: 'hello' })
  })

  it('adds a row that looks like the one above it, and others follow it', async () => {
    const { ann, ben } = await two()
    await type(ann, { A1: '1', A2: '2', A3: '=SUM(A1:A2)' })
    ann.stores.formats.applyToRange(['A2'], { bold: true }, 'Main')
    await ann.sync.commit()
    await settle()
    const row = { type: 'insertRows' as const, sheet: 'Main', at: 2, count: 1, like: 1 }
    expect(await ann.sync.server?.arrange(row)).toBe(true)
    await settle()
    for (const editor of [ann, ben]) {
      expect(await shownIn(editor)).toEqual({ A1: '1', A2: '2', A4: '3' })
      expect(editor.stores.formats.get('A3', 'Main')).toEqual({ bold: true })
    }
    await ann.sync.undo()
    await settle()
    expect(await shownIn(ben)).toEqual({ A1: '1', A2: '2', A3: '3' })
  })

  it('moves rows for everyone, with the formulas that use them, and undoes it', async () => {
    const { ann, ben } = await two()
    await type(ann, { A1: '1', A2: '2', A3: '3', A4: '=A1*10' })
    await settle()
    const move = { type: 'moveRows' as const, sheet: 'Main', at: 0, count: 2, delta: 2 }
    expect(await ann.sync.server?.arrange(move)).toBe(true)
    await settle()
    const moved = { A1: '3 3', A2: '=A3*10 10', A3: '1 1', A4: '2 2' }
    for (const editor of [ann, ben]) expect(await shownIn(editor, 'Main', true)).toEqual(moved)
    await ann.sync.undo()
    await settle()
    const back = { A1: '1 1', A2: '2 2', A3: '3 3', A4: '=A1*10 10' }
    expect(await shownIn(ben, 'Main', true)).toEqual(back)
  })

  it('sorts, and moves cut cells with the formulas that use them', async () => {
    const { ann, ben } = await two()
    await type(ann, { A1: '3', A2: '1', A3: '2', C1: '=A3*10' })
    const rect = { r0: 0, c0: 0, r1: 2, c1: 0 }
    ann.sync.server?.sort({ sheet: 'Main', rect, col: 0, dir: 'asc' })
    await settle()
    expect(await shownIn(ben)).toEqual({ A1: '1', A2: '2', A3: '3', C1: '30' })
    const from = { sheet: 'Main', r0: 2, c0: 0, r1: 2, c1: 0 }
    ann.sync.server?.moveCells(from, { sheet: 'Data', row: 4, col: 1 })
    await ann.sync.commit()
    await settle()
    expect(await shownIn(ben)).toEqual({ A1: '1', A2: '2', C1: '30' })
    expect(await shownIn(ben, 'Data')).toEqual({ B5: '3' })
  })

  it("gives a new sheet the date order of its first editor's time zone, with their first edit", async () => {
    const { sheet, ann, ben } = await two()
    expect(ann.sync.isDayFirst).toBe(true)
    expect(sheet.server.head).toBe(0)
    await type(ann, { A1: '5' })
    await settle()
    const orders = sheet.server
      .changes(0)
      .flatMap(({ change }) =>
        change.ops.flatMap((step) =>
          step.op === 'put' && step.type === 'dateOrder' ? [step.value] : [],
        ),
      )
    expect(orders).toEqual([{ order: 'dmy' }])
    const later = await openEditor(sheet, 'cas', 'mdy')
    expect([ben.sync.isDayFirst, later.sync.isDayFirst]).toEqual([true, true])
  })

  it('makes the sheet smaller for both when rows are deleted, and undo brings them back', async () => {
    const { sheet, ann, ben } = await two()
    await type(ann, { A1: 'x' })
    await settle()
    await ann.sync.server?.arrange({ type: 'deleteRows', sheet: 'Main', at: 1, count: 3 })
    await ann.sync.server?.arrange({ type: 'deleteColumns', sheet: 'Main', at: 1, count: 2 })
    await settle()
    expect([sizeIn(ann), sizeIn(ben)]).toEqual([
      [997, 24],
      [997, 24],
    ])
    await ann.sync.undo()
    await settle()
    expect([sizeIn(ann), sizeIn(ben)]).toEqual([
      [997, 26],
      [997, 26],
    ])
    await addRows(ben, 1997)
    await settle()
    expect([sizeIn(ann), sizeIn(await openEditor(sheet, 'cas'))]).toEqual([
      [1997, 26],
      [1997, 26],
    ])
  })

  it('does not delete every row of a sheet', async () => {
    const { ann, ben } = await two()
    await ann.sync.server?.arrange({ type: 'deleteRows', sheet: 'Main', at: 1, count: 3 })
    await settle()
    const isDone = await ann.sync.server?.arrange({
      type: 'deleteRows',
      sheet: 'Main',
      at: 0,
      count: 997,
    })
    await settle()
    expect([isDone, sizeIn(ann), sizeIn(ben)]).toEqual([false, [997, 26], [997, 26]])
    expect(toast.info).toHaveBeenCalledWith("You can't delete every row or column of a sheet")
  })

  it('says there is no room for text typed below the last row', async () => {
    const { ann } = await two()
    await type(ann, { A600000: '5' })
    expect(toast.info).toHaveBeenCalledWith('There is no room for more rows or columns')
  })
  it("keeps someone else's text typed while you were still typing, and tells you", async () => {
    const { ann, ben } = await two()
    ann.sync.server?.startTyping({ sheet: 'Main', row: 4, col: 2 })
    await settle()
    await type(ben, { C5: 'from Ben' })
    await settle()
    await type(ann, { C5: 'from Ann' })
    await settle()
    expect(await shownIn(ann)).toEqual({ C5: 'from Ben' })
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Someone else just changed'))
    await type(ann, { C5: 'again' })
    await settle()
    expect(await shownIn(ben)).toEqual({ C5: 'again' })
  })

  it("keeps someone else's text when you empty the cell you were typing in", async () => {
    const { ann, ben } = await two()
    await type(ann, { C5: 'draft' })
    await settle()
    ann.sync.server?.startTyping({ sheet: 'Main', row: 4, col: 2 })
    await settle()
    await type(ben, { C5: 'final' })
    await settle()
    const range = { r1: 5, c1: 3, r2: 5, c2: 3 }
    ann.sync.dispatch(command('clearContents', { sheet: 'Main', range }))
    await ann.sync.commit()
    await settle()
    for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ C5: 'final' })
  })

  it('a formula that someone else moved while you typed is not a change to your cell', async () => {
    const { ann, ben } = await two()
    await type(ann, { A1: '5', A3: '=A1*2' })
    await settle()
    ann.sync.server?.startTyping({ sheet: 'Main', row: 2, col: 0 })
    await settle()
    void ben.sync.server?.arrange({ type: 'insertRows', sheet: 'Main', at: 0, count: 1 })
    await settle()
    await type(ann, { A4: 'mine' })
    await settle()
    expect(await shownIn(ben)).toEqual({ A2: '5', A4: 'mine' })
  })

  async function tooLargeWhileTypingA3() {
    const maxChars = 4000
    const sheet = new Sheet({ maxChars })
    const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
    const answer = sheet.request.bind(sheet)
    let reply = () => {}
    const held = new Promise<void>((resolve) => (reply = resolve))
    sheet.request = async (request) => {
      if (request.address === 'push' && (request.body?.length ?? 0) > maxChars) await held
      return answer(request)
    }
    const rows = Array.from({ length: 10 }, (_, i) => i + 1)
    await type(ann, Object.fromEntries(rows.map((n) => [`A${n}`, 'x'.repeat(500)])))
    ann.sync.server?.startTyping({ sheet: 'Main', row: 2, col: 0 })
    await settle()
    toast.info.mockClear()
    return { ann, ben, reply }
  }

  it('keeps text typed in a cell of a too-large change refused while the editor was open', async () => {
    const { ann, ben, reply } = await tooLargeWhileTypingA3()
    reply()
    await settle()
    await type(ann, { A3: 'mine' })
    await settle()
    for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ A3: 'mine' })
    expect(toast.info.mock.calls).toEqual([[expect.stringContaining('too large')]])
  })

  it('tells the page which cells a refused change did not add', async () => {
    const { ann, reply } = await tooLargeWhileTypingA3()
    expect(ann.refused).toEqual([])
    reply()
    await settle()
    const rows = Array.from({ length: 10 }, (_, row) => ({ sheet: 'Main', row, col: 0 }))
    expect(ann.refused).toEqual([rows])
  })

  it('tells the page which cells a change refused at once did not add', async () => {
    const sheet = new Sheet()
    sheet.canWrite = false
    const ann = await openEditor(sheet, 'ann')
    await type(ann, { A1: 'x', B2: 'y' })
    expect(ann.refused).toEqual([
      [
        { sheet: 'Main', row: 0, col: 0 },
        { sheet: 'Main', row: 1, col: 1 },
      ],
    ])
  })

  it('still warns when someone else wrote that cell before the too-large change was refused', async () => {
    const { ann, ben, reply } = await tooLargeWhileTypingA3()
    await type(ben, { A3: 'theirs' })
    await settle()
    reply()
    await settle()
    await type(ann, { A3: 'mine' })
    await settle()
    for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ A3: 'theirs' })
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Someone else just changed'))
  })

  describe('a formula still open in the editor follows lines someone else changes', () => {
    const typingInD1 = async () => {
      const { ann, ben } = await two()
      const rows = Array.from({ length: 10 }, (_, i) => i + 1)
      await type(ann, {
        ...Object.fromEntries(rows.map((n) => [`A${n}`, `row${n}`])),
        ...Object.fromEntries(rows.map((n) => [`B${n}`, String(n * 10)])),
        D2: '=B5*2',
      })
      await settle()
      ann.sync.server?.startTyping({ sheet: 'Main', row: 0, col: 3 })
      return { ann, ben }
    }

    it.each([
      { change: 'insertRows', at: 2, cell: 'D1', entered: 'D2', shown: '=B6*2 100' },
      { change: 'deleteRows', at: 4, cell: 'D1', entered: 'D2', shown: '=#REF!*2 #REF!' },
      { change: 'insertColumns', at: 0, cell: 'E1', entered: 'E2', shown: '=C5*2 100' },
      { change: 'deleteColumns', at: 1, cell: 'C1', entered: 'C2', shown: '=#REF!*2 #REF!' },
    ] as const)('$change', async ({ change, at, cell, entered, shown }) => {
      const { ann, ben } = await typingInD1()
      await ben.sync.server?.arrange({ type: change, sheet: 'Main', at, count: 1 })
      await settle()
      const text = ann.sync.server?.followTyping('=B5*2') ?? ''
      await type(ann, { [cell]: text })
      await settle()
      for (const editor of [ann, ben]) {
        const inputs = await shownIn(editor, 'Main', true)
        expect([inputs[cell], inputs[entered]]).toEqual([shown, shown])
      }
    })

    it('leaves a formula typed after the change as it is typed', async () => {
      const { ann, ben } = await typingInD1()
      await ben.sync.server?.arrange({ type: 'insertRows', sheet: 'Main', at: 2, count: 1 })
      await settle()
      const server = ann.sync.server
      expect(server?.followTyping('')).toBe('')
      expect(server?.followTyping('=B5*2')).toBe('=B5*2')
      await type(ann, { D1: '=B5*2' })
      await settle()
      expect((await shownIn(ben, 'Main', true)).D1).toBe('=B5*2 80')
    })

    it('leaves plain text as it is, in the cell that moved', async () => {
      const { ann, ben } = await two()
      await type(ann, { B5: '50' })
      await settle()
      ann.sync.server?.startTyping({ sheet: 'Main', row: 4, col: 1 })
      await ben.sync.server?.arrange({ type: 'insertRows', sheet: 'Main', at: 2, count: 1 })
      await settle()
      const text = ann.sync.server?.followTyping('B5') ?? ''
      await type(ann, { B6: text })
      await settle()
      expect(await shownIn(ben)).toEqual({ B6: 'B5' })
    })
  })

  it('keeps your own format when someone else inserts a row meanwhile', async () => {
    const { ann, ben } = await two()
    ann.delay(settle(150))
    ann.stores.formats.set('B3', { bold: true }, 'Main')
    void ann.sync.commit()
    void ben.sync.server?.arrange({ type: 'insertRows', sheet: 'Main', at: 9, count: 1 })
    await vi.waitFor(() => expect(ann.remote).toHaveLength(1))
    await settle(250)
    for (const { stores } of [ann, ben])
      expect(stores.formats.get('B3', 'Main')).toEqual({ bold: true })
  })

  it('keeps your own new tab when someone else inserts a row meanwhile', async () => {
    const { ann, ben } = await two()
    ann.delay(settle(150))
    ann.sync.dispatch(command('addSheet', { name: 'Mine' }))
    const typing = type(ann, { A1: 'typed' }, 'Mine')
    void ben.sync.server?.arrange({ type: 'insertRows', sheet: 'Main', at: 9, count: 1 })
    await vi.waitFor(() => expect(ann.remote).toHaveLength(1))
    await type(ann, { A2: 'more' }, 'Mine')
    await typing
    await settle(100)
    for (const editor of [ann, ben])
      expect(await shownIn(editor, 'Mine')).toEqual({ A1: 'typed', A2: 'more' })
  })

  it('a new note where a sort left one behind is a new note', async () => {
    const { ann, ben } = await two()
    const note = (text: string, id: string) =>
      ann.stores.comments.addReply(id, { author: 'a', name: 'A', text, ts: 1 }, 'Main')
    await type(ann, { A1: '9', A2: '1' })
    note('nine', 'A1')
    await ann.sync.commit()
    await settle()
    const rect = { r0: 0, c0: 0, r1: 1, c1: 0 }
    ann.sync.server?.sort({ sheet: 'Main', rect, col: 0, dir: 'asc' })
    await settle()
    note('one', 'A1')
    await ann.sync.commit()
    await settle()
    const texts = ['A1', 'A2'].map((id) => ben.stores.comments.getThread(id, 'Main')?.thread[0])
    expect(texts.map((reply) => reply?.text)).toEqual(['one', 'nine'])
  })

  it('a number format typed with its text does not bring the old text back', async () => {
    const { ann, ben } = await two()
    await type(ann, { A1: '1' })
    const typed = [
      command('setInput', { sheet: 'Main', row: 1, col: 1, input: '0.5' }),
      command('setRangeStyle', {
        sheet: 'Main',
        range: { r1: 1, c1: 1, r2: 1, c2: 1 },
        style: { num_fmt: '0%' },
      }),
    ]
    ann.sync.dispatch(command('batch', { commands: typed }))
    await ann.sync.commit()
    await settle()
    expect(await shownIn(ben)).toEqual({ A1: '50%' })
  })

  it('a duplicated tab shows what was typed, also in a second tab and after opening again', async () => {
    const { sheet, ann, ben } = await two()
    await type(ann, { A1: '$5', A2: '50%', A3: '12345678901234567', A4: '=A1*2' })
    await settle()
    const typed = {
      A1: '5 $5',
      A2: '0.5 50%',
      A3: '12345678901234567 1.23457E+16',
      A4: '=A1*2 $10',
    }
    ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Main (2)' }))
    await ann.sync.commit()
    await settle()
    expect(await shownIn(ann, 'Main (2)', true)).toEqual(typed)
    expect(await shownIn(ben, 'Main (2)', true)).toEqual(typed)
    await type(ann, { A1: '$7' }, 'Main (2)')
    await settle()
    const copied = { ...typed, A1: '7 $7', A4: '=A1*2 $14' }
    expect(await shownIn(ann, 'Main (2)', true)).toEqual(copied)
    expect(await shownIn(ben, 'Main (2)', true)).toEqual(copied)
    expect(await shownIn(await openEditor(sheet, 'cas'), 'Main (2)', true)).toEqual(copied)
    expect(await shownIn(ben, 'Main', true)).toEqual(typed)
    const workbook = new TestWorkbook()
    for (const { change } of sheet.server.changes(0)) workbook.do(...change.ops)
    const copy = workbook.lists.live().find(({ name }) => name === 'Main (2)')?.id ?? ''
    for (const opened of [workbook.reopened(), workbook.reopenedFast()]) {
      const cells = ['A1', 'A2', 'A3', 'A4']
      const seen = cells.map((cell) => `${opened.textAt(cell, copy)} ${opened.shownAt(cell, copy)}`)
      expect(seen).toEqual(['$7 $7', '50% 50%', '12345678901234567 1.23457E+16', '=A1*2 $14'])
    }
  })

  it('shows every digit of a long number in a formula, also after rows and columns move', async () => {
    const { sheet, ann, ben } = await two()
    const long = '=1234567890123456-1234567890123000'
    await type(ann, { A5: long, B5: '=A5+1234567890123456', C5: '=0.1+2' })
    await settle()
    const typed = { A5: `${long} 460`, B5: '=A5+1234567890123456 1.23457E+15', C5: '=0.1+2 2.1' }
    for (const editor of [ann, ben]) expect(await shownIn(editor, 'Main', true)).toEqual(typed)
    const steps = [
      { type: 'insertRows' as const, sheet: 'Main', at: 0, count: 1 },
      { type: 'deleteRows' as const, sheet: 'Main', at: 0, count: 1 },
      { type: 'insertColumns' as const, sheet: 'Main', at: 0, count: 1 },
    ]
    for (const step of steps) expect(await ann.sync.server?.arrange(step)).toBe(true)
    await settle()
    const moved = { B5: `${long} 460`, C5: '=B5+1234567890123456 1.23457E+15', D5: '=0.1+2 2.1' }
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
      expect(await shownIn(editor, 'Main', true)).toEqual(moved)
  })
})
