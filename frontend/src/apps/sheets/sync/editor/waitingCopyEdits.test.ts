import { describe, expect, it, vi } from 'vitest'

import { command, openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

async function two() {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  await type(ann, { A1: 'old' })
  await settle()
  toast.info.mockClear()
  return { sheet, ann, ben }
}

const reply = ({ stores }: Editor, text: string, sheet: string) =>
  stores.comments.addReply('A1', { author: 'a', name: 'A', text, ts: 1 }, sheet)

const repliesIn = ({ stores }: Editor, sheet: string) =>
  stores.comments.getThread('A1', sheet)?.thread.map(({ text }) => text)

function copyTwice(ann: Editor, withNotes = false) {
  ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
  if (withNotes) ann.stores.comments.duplicateSheet('Main', 'Copy')
  void ann.sync.commit()
  ann.sync.dispatch(command('duplicateSheet', { sheet: 'Copy', name: 'Copy2' }))
  if (withNotes) ann.stores.comments.duplicateSheet('Copy', 'Copy2')
  void ann.sync.commit()
}

const A1 = { r0: 0, c0: 0, r1: 0, c1: 0 }

describe('edits on a copy of a copy that is still saving', { timeout: 20_000 }, () => {
  it('moves a cell and the formulas copied twice follow it', async () => {
    const { sheet, ann, ben } = await two()
    await type(ann, { C1: '=A1' })
    await settle()
    copyTwice(ann)
    ann.sync.server?.moveCells({ sheet: 'Copy2', ...A1 }, { sheet: 'Copy2', row: 0, col: 1 })
    void ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
      expect(await shownIn(editor, 'Copy2', true)).toEqual({ B1: 'old old', C1: '=B1 old' })
      expect(await shownIn(editor, 'Copy', true)).toEqual({ A1: 'old old', C1: '=A1 old' })
    }
    expect(toast.info).not.toHaveBeenCalled()
  })

  it.each([
    {
      moved: 'Main',
      shown: {
        Main: { B1: 'old old' },
        Copy: { A1: 'old old', C1: '=Main!B1 old' },
        Copy2: { A1: 'old old', C1: '=Main!B1 old' },
      },
    },
    {
      moved: 'Copy2',
      shown: {
        Main: { A1: 'old old' },
        Copy: { A1: 'old old', C1: '=Main!A1 old' },
        Copy2: { B1: 'old old', C1: '=Main!A1 old' },
      },
    },
  ])(
    'keeps a formula typed on the middle copy pointing at Main when $moved moves a cell',
    async ({ moved, shown }) => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      void ann.sync.commit()
      ann.sync.dispatch(command('setInput', { sheet: 'Copy', row: 1, col: 3, input: '=Main!A1' }))
      void ann.sync.commit()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Copy', name: 'Copy2' }))
      void ann.sync.commit()
      ann.sync.server?.moveCells({ sheet: moved, ...A1 }, { sheet: moved, row: 0, col: 1 })
      void ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
        for (const [tab, cells] of Object.entries(shown))
          expect(await shownIn(editor, tab, true)).toEqual(cells)
      expect(toast.info).not.toHaveBeenCalled()
    },
  )

  it('replies on a note copied twice before the copies are saved', async () => {
    const { sheet, ann, ben } = await two()
    reply(ann, 'first', 'Main')
    await ann.sync.commit()
    await settle()
    copyTwice(ann, true)
    reply(ann, 'second', 'Copy2')
    void ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
      expect(repliesIn(editor, 'Copy2')).toEqual(['first', 'second'])
      expect(repliesIn(editor, 'Copy')).toEqual(['first'])
    }
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('writes a copy of a copy whose source text is still waiting', async () => {
    const { sheet, ann, ben } = await two()
    ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
    ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 1, input: 'waiting' }))
    void ann.sync.commit()
    copyTwice(ann)
    ann.sync.server?.moveCells({ sheet: 'Copy2', ...A1 }, { sheet: 'Copy2', row: 0, col: 1 })
    void ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
      expect(await shownIn(editor, 'Copy2')).toEqual({ B1: 'waiting' })
      expect(await shownIn(editor, 'Copy')).toEqual({ A1: 'waiting' })
    }
    expect(toast.info).not.toHaveBeenCalled()
  })
})

describe('a cut of a waiting formula someone else changed', { timeout: 20_000 }, () => {
  it('moves the formula as the sheet shows it, with no clash', async () => {
    const { sheet, ann, ben } = await two()
    await type(ann, { B1: 'kept' })
    await settle()
    let confirm = () => {}
    const confirmed = new Promise<void>((resolve) => (confirm = resolve))
    const request = sheet.request.bind(sheet)
    let isHeld = true
    sheet.request = async (asked) => {
      if (asked.address === 'push' && isHeld) {
        isHeld = false
        await ben.sync.server?.arrange({ type: 'deleteColumns', sheet: 'Main', at: 0, count: 1 })
        await settle()
        await confirmed
      }
      return request(asked)
    }
    ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
    ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 3, input: '=A1&B1' }))
    void ann.sync.commit()
    await settle(100)
    ann.sync.server?.moveCells(
      { sheet: 'Main', r0: 0, c0: 1, r1: 0, c1: 1 },
      { sheet: 'Main', row: 0, col: 3 },
    )
    void ann.sync.commit()
    await settle()
    confirm()
    await settle(200)
    const shown = await shownIn(ann, 'Main', true)
    for (const editor of [ben, await openEditor(sheet, 'cas')])
      expect(await shownIn(editor, 'Main', true)).toEqual(shown)
    expect(Object.values(shown)).toContain('=#REF!&A1 #REF!')
    expect(toast.info).not.toHaveBeenCalled()
  })
})

describe('two moves in one action', { timeout: 20_000 }, () => {
  it('points a formula at the cell after both moves', async () => {
    const { sheet, ann, ben } = await two()
    await type(ann, { C1: '=A1' })
    await settle()
    ann.sync.server?.moveCells({ sheet: 'Main', ...A1 }, { sheet: 'Main', row: 0, col: 1 })
    ann.sync.server?.moveCells(
      { sheet: 'Main', r0: 0, c0: 1, r1: 0, c1: 1 },
      { sheet: 'Main', row: 0, col: 3 },
    )
    await ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
      expect(await shownIn(editor, 'Main', true)).toEqual({ D1: 'old old', C1: '=D1 old' })
    expect(toast.info).not.toHaveBeenCalled()
  })
})

describe('edits on a copy in the same action as the duplicate', { timeout: 20_000 }, () => {
  async function copied() {
    const all = await two()
    reply(all.ann, 'first', 'Main')
    await all.ann.sync.commit()
    await settle()
    all.ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
    all.ann.stores.comments.duplicateSheet('Main', 'Copy')
    all.ann.stores.formats.duplicateSheet('Main', 'Copy')
    await Promise.resolve()
    return all
  }

  it('lands a reply put on the copy before the action ends', async () => {
    const { sheet, ann, ben } = await copied()
    reply(ann, 'second', 'Copy')
    await ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
      expect(repliesIn(editor, 'Copy')).toEqual(['first', 'second'])
      expect(repliesIn(editor, 'Main')).toEqual(['first'])
    }
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('lands a format put on the copy before the action ends', async () => {
    const { sheet, ann, ben } = await copied()
    ann.stores.formats.set('B2', { bold: true }, 'Copy')
    await ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
      expect(editor.stores.formats.get('B2', 'Copy')['bold']).toBe(true)
      expect(editor.stores.formats.get('B2', 'Main')['bold']).toBeUndefined()
    }
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('still copies what the duplicate copied, once', async () => {
    const { sheet, ann, ben } = await copied()
    await ann.sync.commit()
    await settle(200)
    for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
      expect(repliesIn(editor, 'Copy')).toEqual(['first'])
  })
})
