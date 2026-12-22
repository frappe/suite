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

function holdFirstPush(sheet: Sheet): () => void {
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
  return confirm
}

const reply = ({ stores }: Editor, text: string, sheet: string) =>
  stores.comments.addReply('A1', { author: 'a', name: 'A', text, ts: 1 }, sheet)

const repliesIn = ({ stores }: Editor, sheet: string) =>
  stores.comments.getThread('A1', sheet)?.thread.map(({ text }) => text)

describe(
  'edits made while a tab add, delete or duplicate is still saving',
  { timeout: 20_000 },
  () => {
    it('keeps a second reply on a note of a new tab', async () => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      void ann.sync.commit()
      reply(ann, 'first', 'Plan')
      void ann.sync.commit()
      reply(ann, 'second', 'Plan')
      void ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
        expect(repliesIn(editor, 'Plan')).toEqual(['first', 'second'])
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('writes a filled cell of a copied tab in the same action', async () => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Copy', row: 1, col: 1, input: 'new' }))
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: 'new' })
        expect(await shownIn(editor)).toEqual({ A1: 'old' })
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      expect(ben.client.sheets).toEqual(['Main', 'Data'])
    })

    it.each([
      { what: 'in later actions', isOne: false },
      { what: 'in the same action', isOne: true },
    ])(
      'moves a cell typed after a tab delete $what, before the delete is saved',
      async ({ isOne }) => {
        const { sheet, ann, ben } = await two()
        ann.sync.dispatch(command('deleteSheet', { sheet: 'Data' }))
        if (!isOne) void ann.sync.commit()
        ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 1, input: 'typed' }))
        if (!isOne) void ann.sync.commit()
        const from = { sheet: 'Main', r0: 0, c0: 0, r1: 0, c1: 0 }
        ann.sync.server?.moveCells(from, { sheet: 'Main', row: 0, col: 1 })
        void ann.sync.commit()
        await settle(200)
        for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
          expect(await shownIn(editor)).toEqual({ B1: 'typed' })
        expect(toast.info).not.toHaveBeenCalled()
        if (isOne) return
        await ann.sync.undo()
        await settle(200)
        expect(await shownIn(ben)).toEqual({ A1: 'typed' })
      },
    )

    it('formats a filled cell of a copied tab and keeps its text', async () => {
      const { sheet, ann, ben } = await two()
      await type(ann, { A1: '0.5' })
      await settle()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      const range = { r1: 1, c1: 1, r2: 1, c2: 1 }
      ann.sync.dispatch(
        command('setRangeStyle', { sheet: 'Copy', range, style: { num_fmt: '0%' } }),
      )
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: '50%' })
        expect(await shownIn(editor)).toEqual({ A1: '0.5' })
      }
      expect(toast.info).not.toHaveBeenCalled()
    })

    it("keeps a teammate's note change made while a reply waits behind a tab change", async () => {
      const { sheet, ann, ben } = await two()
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
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      reply(ann, 'first', 'Main')
      void ann.sync.commit()
      await settle()
      reply(ben, 'theirs', 'Main')
      await ben.sync.commit()
      await settle()
      reply(ann, 'second', 'Main')
      void ann.sync.commit()
      await settle()
      confirm()
      await settle(200)
      for (const editor of [ann, ben])
        expect(repliesIn(editor, 'Main')).toEqual(['theirs', 'second'])
      expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Someone else just changed'))
    })

    it('formats a copied cell whose source text is still waiting', async () => {
      const { sheet, ann, ben } = await two()
      await type(ann, { A1: '0.5' })
      await settle()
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
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 1, input: '0.25' }))
      void ann.sync.commit()
      await settle()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      const range = { r1: 1, c1: 1, r2: 1, c2: 1 }
      ann.sync.dispatch(
        command('setRangeStyle', { sheet: 'Copy', range, style: { num_fmt: '0%' } }),
      )
      void ann.sync.commit()
      await settle()
      confirm()
      await settle(200)
      for (const editor of [ann, ben]) {
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: '25%' })
        expect(await shownIn(editor)).toEqual({ A1: '0.25' })
      }
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('writes a copied tab in later actions before the copy is saved', async () => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      void ann.sync.commit()
      void type(ann, { A1: 'new' }, 'Copy')
      void type(ann, { A1: 'newer' }, 'Copy')
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: 'newer' })
      expect(toast.info).not.toHaveBeenCalled()
    })

    it.each([
      { what: 'a new tab', isCopy: false },
      { what: 'a copied tab', isCopy: true },
    ])('moves a cell on $what before the tab is saved', async ({ isCopy }) => {
      const { sheet, ann, ben } = await two()
      const tab = isCopy ? 'Copy' : 'Plan'
      ann.sync.dispatch(
        isCopy
          ? command('duplicateSheet', { sheet: 'Main', name: 'Copy' })
          : command('addSheet', { name: 'Plan' }),
      )
      if (!isCopy)
        ann.sync.dispatch(command('setInput', { sheet: 'Plan', row: 1, col: 1, input: 'old' }))
      void ann.sync.commit()
      const from = { sheet: tab, r0: 0, c0: 0, r1: 0, c1: 0 }
      ann.sync.server?.moveCells(from, { sheet: tab, row: 0, col: 1 })
      void ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, tab)).toEqual({ B1: 'old' })
        expect(await shownIn(editor)).toEqual({ A1: 'old' })
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      for (const editor of [ann, ben]) expect(await shownIn(editor, tab)).toEqual({ A1: 'old' })
    })

    it('moves a cell on a copied tab and the copied formulas follow it', async () => {
      const { sheet, ann, ben } = await two()
      await type(ann, { C1: '=A1' })
      await settle()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      void ann.sync.commit()
      const from = { sheet: 'Copy', r0: 0, c0: 0, r1: 0, c1: 0 }
      ann.sync.server?.moveCells(from, { sheet: 'Copy', row: 0, col: 1 })
      void ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, 'Copy', true)).toEqual({ B1: 'old old', C1: '=B1 old' })
        expect(await shownIn(editor, 'Main', true)).toEqual({ A1: 'old old', C1: '=A1 old' })
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Copy', true)).toEqual({ A1: 'old old', C1: '=A1 old' })
    })

    it('moves a cell after typing over a formula that points at it', async () => {
      const { sheet, ann, ben } = await two()
      await type(ann, { C1: '=A1' })
      await settle()
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 3, input: 'mine' }))
      void ann.sync.commit()
      const from = { sheet: 'Main', r0: 0, c0: 0, r1: 0, c1: 0 }
      ann.sync.server?.moveCells(from, { sheet: 'Main', row: 0, col: 1 })
      void ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
        expect(await shownIn(editor)).toEqual({ B1: 'old', C1: 'mine' })
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('clears the filled cells of a copied tab in the same action', async () => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      const range = { r1: 1, c1: 1, r2: 1, c2: 1 }
      ann.sync.dispatch(command('clearContents', { sheet: 'Copy', range }))
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, 'Copy')).toEqual({})
        expect(await shownIn(editor)).toEqual({ A1: 'old' })
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      expect(ben.client.sheets).toEqual(['Main', 'Data'])
    })

    it('moves a cell whose number format is still waiting', async () => {
      const { sheet, ann, ben } = await two()
      await type(ann, { A1: '0.5' })
      await settle()
      const confirm = holdFirstPush(sheet)
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      const range = { r1: 1, c1: 1, r2: 1, c2: 1 }
      ann.sync.dispatch(
        command('setRangeStyle', { sheet: 'Main', range, style: { num_fmt: '0%' } }),
      )
      void ann.sync.commit()
      await settle()
      const from = { sheet: 'Main', r0: 0, c0: 0, r1: 0, c1: 0 }
      ann.sync.server?.moveCells(from, { sheet: 'Main', row: 0, col: 1 })
      void ann.sync.commit()
      await settle()
      confirm()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
        expect(await shownIn(editor)).toEqual({ B1: '50%' })
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ A1: '50%' })
    })

    it('replies on a note of a copied tab before the copy is saved', async () => {
      const { sheet, ann, ben } = await two()
      reply(ann, 'first', 'Main')
      await ann.sync.commit()
      await settle()
      const confirm = holdFirstPush(sheet)
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      ann.stores.comments.duplicateSheet('Main', 'Copy')
      void ann.sync.commit()
      await settle()
      reply(ann, 'second', 'Copy')
      void ann.sync.commit()
      await settle()
      confirm()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(repliesIn(editor, 'Copy')).toEqual(['first', 'second'])
        expect(repliesIn(editor, 'Main')).toEqual(['first'])
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      expect(repliesIn(ben, 'Copy')).toEqual(['first'])
      await ann.sync.undo()
      await settle(200)
      expect(ben.client.sheets).toEqual(['Main', 'Data'])
    })

    it('writes a copied cell after changing its source in the same action', async () => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 1, input: 'changed' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Copy', row: 1, col: 1, input: 'new' }))
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: 'new' })
        expect(await shownIn(editor)).toEqual({ A1: 'changed' })
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      expect(ben.client.sheets).toEqual(['Main', 'Data'])
      expect(await shownIn(ben)).toEqual({ A1: 'old' })
    })

    it('formats a copied cell after changing its source in the same action', async () => {
      const { sheet, ann, ben } = await two()
      await type(ann, { A1: '0.5' })
      await settle()
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 1, input: '0.25' }))
      const range = { r1: 1, c1: 1, r2: 1, c2: 1 }
      ann.sync.dispatch(
        command('setRangeStyle', { sheet: 'Copy', range, style: { num_fmt: '0%' } }),
      )
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: '50%' })
        expect(await shownIn(editor)).toEqual({ A1: '0.25' })
      }
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('points a waiting formula at a cell moved before it is saved', async () => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Main', row: 1, col: 3, input: '=A1' }))
      void ann.sync.commit()
      const from = { sheet: 'Main', r0: 0, c0: 0, r1: 0, c1: 0 }
      ann.sync.server?.moveCells(from, { sheet: 'Main', row: 0, col: 1 })
      void ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')])
        expect(await shownIn(editor, 'Main', true)).toEqual({ B1: 'old old', C1: '=B1 old' })
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Main', true)).toEqual({ A1: 'old old', C1: '=A1 old' })
    })

    it("keeps someone else's change that reaches a copied tab first, and tells the writer", async () => {
      const { sheet, ann, ben } = await two()
      let confirm = () => {}
      const confirmed = new Promise<void>((resolve) => (confirm = resolve))
      const request = sheet.request.bind(sheet)
      let isHeld = true
      sheet.request = async (asked) => {
        if (asked.address === 'push' && isHeld) {
          isHeld = false
          await type(ben, { A1: 'theirs' })
          await settle()
          await confirmed
        }
        return request(asked)
      }
      ann.sync.dispatch(command('duplicateSheet', { sheet: 'Main', name: 'Copy' }))
      ann.sync.dispatch(command('setInput', { sheet: 'Copy', row: 1, col: 1, input: 'new' }))
      void ann.sync.commit()
      await settle(100)
      confirm()
      await settle(200)
      for (const editor of [ann, ben])
        expect(await shownIn(editor, 'Copy')).toEqual({ A1: 'theirs' })
      expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Someone else just changed'))
    })
  },
)
