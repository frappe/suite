import { describe, expect, it, vi } from 'vitest'

import { command, openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

const write = ({ sync }: Editor, sheet: string, row: number, input: string) =>
  sync.dispatch(command('setInput', { sheet, row, col: 1, input }))

async function two() {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  await type(ann, { A1: 'old' })
  await settle()
  toast.info.mockClear()
  return { sheet, ann, ben }
}

describe(
  'one action that adds or deletes a tab and writes a cell twice',
  { timeout: 20_000 },
  () => {
    it.each([
      { what: 'adds a tab and writes in it', tab: 'Plan', change: 'addSheet' },
      { what: 'adds a tab and writes in another', tab: 'Main', change: 'addSheet' },
      { what: 'deletes a tab', tab: 'Main', change: 'deleteSheet' },
    ])('$what: the last write and all after it land, as one undo step', async ({ tab, change }) => {
      const { sheet, ann, ben } = await two()
      ann.sync.dispatch(
        command(change, change === 'addSheet' ? { name: 'Plan' } : { sheet: 'Data' }),
      )
      write(ann, tab, 1, '=sum(b1:b2)')
      write(ann, tab, 1, 'second')
      write(ann, tab, 1, 'third')
      write(ann, tab, 2, 'after')
      ann.stores.formats.set('A2', { bold: true }, tab)
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben, await openEditor(sheet, 'cas')]) {
        expect(await shownIn(editor, tab)).toEqual({ A1: 'third', A2: 'after' })
        expect(editor.stores.formats.get('A2', tab)).toEqual({ bold: true })
      }
      expect(toast.info).not.toHaveBeenCalled()
      await ann.sync.undo()
      await settle(200)
      expect(ben.client.sheets).toEqual(['Main', 'Data'])
      expect(ann.sync.canUndo).toBe(true)
      expect(await shownIn(ben)).toEqual({ A1: 'old' })
    })

    it('keeps the last write when one batch writes a cell twice', async () => {
      const { ann, ben } = await two()
      const commands = ['first', 'last'].map((input) =>
        command('setInput', { sheet: 'Main', row: 1, col: 1, input }),
      )
      ann.sync.dispatch(command('batch', { commands }))
      await ann.sync.commit()
      await settle(200)
      expect(await shownIn(ben)).toEqual({ A1: 'last' })
    })

    it("keeps someone else's unseen text when one batch writes a cell twice", async () => {
      const { ann, ben } = await two()
      const commands = ['first', 'last'].map((input) =>
        command('setInput', { sheet: 'Main', row: 1, col: 1, input }),
      )
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      ann.sync.dispatch(command('batch', { commands }))
      await settle(200)
      await type(ben, { A1: 'theirs' })
      await settle(100)
      await ann.sync.commit()
      await settle(200)
      for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ A1: 'theirs' })
      expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Someone else just changed'))
    })

    it("saves what is typed over someone else's text that shows while the tab saves", async () => {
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
      write(ann, 'Main', 1, 'first')
      void ann.sync.commit()
      await settle()
      await type(ben, { A1: 'theirs' })
      await settle()
      expect(await shownIn(ann)).toEqual({ A1: 'theirs' })
      await type(ann, { A1: 'mine' })
      confirm()
      await settle(200)
      for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ A1: 'mine' })
    })

    it('saves what is typed after its own formula lands while a later action waits', async () => {
      const { sheet, ann, ben } = await two()
      const confirms: (() => void)[] = []
      const request = sheet.request.bind(sheet)
      sheet.request = async (asked) => {
        if (asked.address === 'push') await new Promise<void>((resolve) => confirms.push(resolve))
        return request(asked)
      }
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      write(ann, 'Main', 1, '=sum(d1:d2)')
      void ann.sync.commit()
      ann.sync.dispatch(command('addSheet', { name: 'Next' }))
      write(ann, 'Main', 1, 'second')
      void ann.sync.commit()
      await settle()
      confirms.shift()?.()
      await settle(150)
      expect(await shownIn(ann)).toEqual({ A1: '0' })
      write(ann, 'Main', 1, 'third')
      void ann.sync.commit()
      for (let i = 0; i < 5; i++) {
        await settle()
        confirms.shift()?.()
      }
      await settle(150)
      for (const editor of [ann, ben]) expect(await shownIn(editor)).toEqual({ A1: 'third' })
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('formats in a batch keep the text the batch wrote', async () => {
      const { ann, ben } = await two()
      const format = (col: number) =>
        command('setRangeStyle', {
          sheet: 'Main',
          range: { r1: 1, c1: col, r2: 1, c2: col },
          style: { num_fmt: '0%' },
        })
      const input = command('setInput', { sheet: 'Main', row: 1, col: 1, input: '0.5' })
      ann.sync.dispatch(command('batch', { commands: [input, format(2), format(1)] }))
      await ann.sync.commit()
      await settle(200)
      expect(await shownIn(ben)).toEqual({ A1: '50%' })
    })

    it('keeps a second action on the new tab made before the tab is saved', async () => {
      const { ann, ben } = await two()
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      void ann.sync.commit()
      write(ann, 'Plan', 1, '=sum(b1:b2)')
      void ann.sync.commit()
      write(ann, 'Plan', 1, 'last')
      void ann.sync.commit()
      await settle(200)
      expect(await shownIn(ben, 'Plan')).toEqual({ A1: 'last' })
      expect(toast.info).not.toHaveBeenCalled()
    })

    it('formats and clears what the same action wrote', async () => {
      const { ann, ben } = await two()
      ann.sync.dispatch(command('addSheet', { name: 'Plan' }))
      write(ann, 'Plan', 1, '0.5')
      write(ann, 'Plan', 2, 'gone')
      const range = { r1: 1, c1: 1, r2: 1, c2: 1 }
      ann.sync.dispatch(
        command('setRangeStyle', { sheet: 'Plan', range, style: { num_fmt: '0%' } }),
      )
      const cleared = { r1: 2, c1: 1, r2: 2, c2: 1 }
      ann.sync.dispatch(command('clearContents', { sheet: 'Plan', range: cleared }))
      await ann.sync.commit()
      await settle(200)
      expect(await shownIn(ben, 'Plan')).toEqual({ A1: '50%' })
    })
  },
)
