import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { clearTypedFormats } from '../engine/typed-formats'
import { roots } from './schema'
import {
  cmd,
  displays,
  inputs,
  openTab,
  storeState,
  sync,
  twoTabs,
  type,
  type Tab,
} from './test-tabs'
import { createUndo, type Selection, type Undo } from './undo'

function withUndo(t: Tab) {
  let selection: Selection | null = null
  const undo = createUndo({ doc: t.doc, glue: t.glue, getSelection: () => selection })
  return {
    undo,
    select: (s: Selection | null) => (selection = s),
  }
}

async function undoTabs(): Promise<[Tab, Tab, Undo]> {
  const [a, b] = await twoTabs()
  return [a, b, withUndo(a).undo]
}

async function expectConverged(a: Tab, b: Tab) {
  await sync(a, b)
  expect(await inputs(b)).toEqual(await inputs(a))
  expect(await displays(b)).toEqual(await displays(a))
  expect(storeState(b)).toEqual(storeState(a))
}

function toolbar(u: Undo) {
  const shown = { undo: u.canUndo(), redo: u.canRedo() }
  u.onChange(() => Object.assign(shown, { undo: u.canUndo(), redo: u.canRedo() }))
  return shown
}

async function boldItalicStrike(t: Tab) {
  for (const key of ['bold', 'italic', 'strikethrough'] as const) {
    t.stores.formats.toggleRange(['A1'], key, 'Sheet1')
    await t.glue.commit()
  }
}

async function insertRow(t: Tab, row: number) {
  t.glue.dispatch(cmd('insertRows', { sheet: 'Sheet1', row, count: 1 }))
  await t.glue.commit()
}

describe('undo: own steps', () => {
  it('undoes and redoes typing, one commit per step', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', '1')
    await type(a, 'Sheet1', 'A2', '=A1*2')
    expect(await ua.undo()).toMatchObject({ done: true })
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '1' })
    await ua.redo()
    expect((await displays(a))['Sheet1!A2']).toBe('2')
    await expectConverged(a, b)
  })

  it('undoes and redoes clearing a typed format, in both tabs and after a reload', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'J6', '15%')
    await type(a, 'Sheet1', 'J7', '$1.50')
    await sync(a, b)
    await clearTypedFormats(['J6', 'J7'], 'Sheet1', {
      dispatch: (c) => a.glue.dispatch(c),
      command: cmd,
      readInputs: async (sheet, r) =>
        (
          await a.client.readViewport({
            sheet,
            r1: r.r0 + 1,
            c1: r.c0 + 1,
            r2: r.r1 + 1,
            c2: r.c1 + 1,
            includeInputs: true,
          })
        ).inputs ?? [],
    })
    await a.glue.commit()
    const plain = { 'Sheet1!J6': '0.15', 'Sheet1!J7': '1.5' }
    await sync(a, b)
    expect(await displays(a)).toEqual(plain)
    expect(await displays(b)).toEqual(plain)
    expect(await displays(await openTab('reload', a.doc))).toEqual(plain)

    await ua.undo()
    await sync(a, b)
    const typed = { 'Sheet1!J6': '15%', 'Sheet1!J7': '$1.50' }
    expect(await displays(a)).toEqual(typed)
    expect(await displays(b)).toEqual(typed)

    await ua.redo()
    await sync(a, b)
    expect(await displays(a)).toEqual(plain)
    expect(await displays(b)).toEqual(plain)
    expect(await displays(await openTab('reload', a.doc))).toEqual(plain)
  })

  it('undoes clearing a cell', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'B2', 'x')
    await type(a, 'Sheet1', 'B2', '')
    expect(await ua.undo()).toEqual({ done: true, selection: null })
    expect(await inputs(a)).toEqual({ 'Sheet1!B2': 'x' })
    await expectConverged(a, b)
  })

  it('undoes a row insert: cells move back and formulas point where they did', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', '1')
    await type(a, 'Sheet1', 'A2', '=A1*2')
    await insertRow(a, 1)
    expect(await inputs(a)).toEqual({ 'Sheet1!A2': '1', 'Sheet1!A3': '=A2*2' })
    await ua.undo()
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '1', 'Sheet1!A2': '=A1*2' })
    await ua.redo()
    expect(await inputs(a)).toEqual({ 'Sheet1!A2': '1', 'Sheet1!A3': '=A2*2' })
    await expectConverged(a, b)
  })

  it('undoes inserted rows and the formatting copied into them in one step', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', '1')
    a.stores.formats.set('A1', { bold: true })
    await a.glue.commit()
    const before = storeState(a)
    a.glue.dispatch(cmd('insertRows', { sheet: 'Sheet1', row: 2, count: 3 }))
    a.stores.formats.copyRow(0, 1, 3)
    await a.glue.commit()
    expect(a.stores.formats.get('A4')).toEqual({ bold: true })
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '1' })
    await ua.undo()
    expect(storeState(a)).toEqual(before)
    expect(a.stores.formats.get('A2')).toEqual({})
    await ua.redo()
    expect(a.stores.formats.get('A4')).toEqual({ bold: true })
    await expectConverged(a, b)
  })

  it('undoes a row delete: its cells and the formulas that read them come back', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', '1')
    await type(a, 'Sheet1', 'A2', '=A1*2')
    a.glue.dispatch(cmd('deleteRows', { sheet: 'Sheet1', row: 1, count: 1 }))
    await a.glue.commit()
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '=#REF!*2' })
    await ua.undo()
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '1', 'Sheet1!A2': '=A1*2' })
    expect((await displays(a))['Sheet1!A2']).toBe('2')
    await expectConverged(a, b)
  })

  it('undoes a row delete that shrank a range: the range comes back whole', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', '10')
    await type(a, 'Sheet1', 'A2', '20')
    await type(a, 'Sheet1', 'B3', '=SUM(A1:A10)')
    a.glue.dispatch(cmd('deleteRows', { sheet: 'Sheet1', row: 1, count: 1 }))
    await a.glue.commit()
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '20', 'Sheet1!B2': '=SUM(A1:A9)' })
    await sync(a, b)
    expect(await inputs(b)).toEqual(await inputs(a))
    await ua.undo()
    expect(await inputs(a)).toEqual({
      'Sheet1!A1': '10',
      'Sheet1!A2': '20',
      'Sheet1!B3': '=SUM(A1:A10)',
    })
    expect((await displays(a))['Sheet1!B3']).toBe('30')
    await expectConverged(a, b)
  })

  it('undoes adding a sheet', async () => {
    const [a, b, ua] = await undoTabs()
    a.glue.dispatch(cmd('addSheet', { name: 'Two' }))
    await a.glue.commit()
    await type(a, 'Two', 'A1', 'x')
    await ua.undo()
    await ua.undo()
    expect(a.client.sheets).toEqual(['Sheet1'])
    await sync(a, b)
    expect(b.client.sheets).toEqual(['Sheet1'])
  })

  it('undoing a sheet delete opens the restored sheet; redo goes back to where the delete left you', async () => {
    const [a] = await twoTabs()
    const { undo: ua, select } = withUndo(a)
    a.glue.dispatch(cmd('addSheet', { name: 'Two' }))
    a.glue.dispatch(cmd('addSheet', { name: 'Three' }))
    await a.glue.commit()
    const onThree = { sheet: 'Three', r0: 4, c0: 2, r1: 4, c1: 2 }
    select(onThree)
    a.glue.dispatch(cmd('deleteSheet', { sheet: 'Two' }))
    await a.glue.commit()
    const undone = await ua.undo()
    expect(a.client.sheets).toEqual(['Sheet1', 'Two', 'Three'])
    expect(undone.selection).toEqual({ sheet: 'Two', r0: 0, c0: 0, r1: 0, c1: 0 })
    const redone = await ua.redo()
    expect(a.client.sheets).toEqual(['Sheet1', 'Three'])
    expect(redone.selection).toEqual(onThree)
  })

  it('stays put when a collaborator adds a sheet while an undo settles', async () => {
    const [a, b] = await twoTabs()
    const { undo: ua, select } = withUndo(a)
    const onSheet1 = { sheet: 'Sheet1', r0: 0, c0: 0, r1: 0, c1: 0 }
    select(onSheet1)
    await type(a, 'Sheet1', 'A1', 'mine')
    await sync(a, b)
    let undone = false
    a.doc.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.origin instanceof Y.UndoManager) undone = true
    })
    const settled = a.glue.settled.bind(a.glue)
    let added = false
    a.glue.settled = async () => {
      if (undone && !added) {
        added = true
        b.glue.dispatch(cmd('addSheet', { name: 'Remote' }))
        await b.glue.commit()
        for (const m of b.outbox.splice(0)) a.glue.receive(m)
      }
      return settled()
    }
    const result = await ua.undo()
    expect(added).toBe(true)
    expect(a.client.sheets).toEqual(['Sheet1', 'Remote'])
    expect(result.selection).toEqual(onSheet1)
  })

  it("never undoes the other tab's steps", async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', 'mine')
    await sync(a, b)
    await type(b, 'Sheet1', 'B1', 'theirs')
    await sync(a, b)
    await ua.undo()
    expect(ua.canUndo()).toBe(false)
    expect(await ua.undo()).toMatchObject({ done: false })
    await expectConverged(a, b)
    expect(await inputs(a)).toEqual({ 'Sheet1!B1': 'theirs' })
  })

  it("a new step clears redo; the other tab's steps don't", async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', '1')
    await ua.undo()
    await type(b, 'Sheet1', 'B1', 'theirs')
    await sync(a, b)
    expect(ua.canRedo()).toBe(true)
    await type(a, 'Sheet1', 'A2', '2')
    expect(ua.canRedo()).toBe(false)
  })

  it("growing rows is not undone: the other tab's cell in a grown row survives", async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'C5', 'mine')
    await sync(a, b)
    await type(b, 'Sheet1', 'D5', 'theirs')
    await sync(a, b)
    await ua.undo()
    await expectConverged(a, b)
    expect(await inputs(a)).toEqual({ 'Sheet1!D5': 'theirs' })
  })

  it('never lowers the high-water mark of grown row names', async () => {
    const [a, , ua] = await undoTabs()
    await type(a, 'Sheet1', 'A3', 'x')
    const tails = JSON.stringify([...roots(a.doc).tails.entries()])
    await ua.undo()
    expect(JSON.stringify([...roots(a.doc).tails.entries()])).toBe(tails)
  })

  it('an action not committed yet is committed first, then undone', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', 'kept')
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: 'open' }))
    await ua.undo()
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': 'kept' })
    expect(ua.canUndo()).toBe(true)
    await expectConverged(a, b)
  })

  it('keeps at most maxSteps steps', async () => {
    const [a] = await twoTabs()
    const ua = createUndo({ doc: a.doc, glue: a.glue, maxSteps: 3 })
    for (let i = 1; i <= 5; i++) await type(a, 'Sheet1', `A${i}`, String(i))
    let n = 0
    while ((await ua.undo()).done) n++
    expect(n).toBe(3)
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': '1', 'Sheet1!A2': '2' })
  })
})

describe('undo: moved and deleted columns', () => {
  const start = { 'Sheet1!A1': '1', 'Sheet1!B1': '2', 'Sheet1!C1': '3', 'Sheet1!D1': '=A1' }

  async function expectAll(a: Tab, b: Tab, want: Record<string, string>) {
    await expectConverged(a, b)
    expect(await inputs(a)).toEqual(want)
    const reloaded = await openTab('reload', a.doc)
    expect(await inputs(reloaded)).toEqual(want)
    expect(await displays(reloaded)).toEqual(await displays(a))
  }

  async function filledTabs() {
    const [a, b, ua] = await undoTabs()
    for (const [at, input] of Object.entries(start)) await type(a, 'Sheet1', at.slice(7), input)
    await sync(a, b)
    return [a, b, ua] as const
  }

  it.each([
    [
      'a column moved left',
      'moveColumns',
      { col: 3, count: 1, delta: -2 },
      { 'Sheet1!A1': '3', 'Sheet1!B1': '1', 'Sheet1!C1': '2', 'Sheet1!D1': '=B1' },
    ],
    [
      'a column moved right',
      'moveColumns',
      { col: 1, count: 1, delta: 2 },
      { 'Sheet1!A1': '2', 'Sheet1!B1': '3', 'Sheet1!C1': '1', 'Sheet1!D1': '=C1' },
    ],
    [
      'an unused column moved left',
      'moveColumns',
      { col: 6, count: 1, delta: -5 },
      { 'Sheet1!B1': '1', 'Sheet1!C1': '2', 'Sheet1!D1': '3', 'Sheet1!E1': '=B1' },
    ],
    [
      'a deleted column',
      'deleteColumns',
      { col: 2, count: 1 },
      { 'Sheet1!A1': '1', 'Sheet1!B1': '3', 'Sheet1!C1': '=A1' },
    ],
  ])('undoes and redoes %s, twice', async (_name, command, payload, changed) => {
    const [a, b, ua] = await filledTabs()
    a.glue.dispatch(cmd(command, { sheet: 'Sheet1', ...payload }))
    await a.glue.commit()
    await expectAll(a, b, changed)
    for (let i = 0; i < 2; i++) {
      expect(await ua.undo()).toMatchObject({ done: true })
      await expectAll(a, b, start)
      expect(await ua.redo()).toMatchObject({ done: true })
      await expectAll(a, b, changed)
    }
  })

  it.each([
    ['typed-in', 3, 'C2'],
    ['never used', 6, 'F2'],
  ])(
    "moves a column that was %s back with the other tab's cell in it",
    async (_name, col, back) => {
      const [a, b, ua] = await filledTabs()
      a.glue.dispatch(cmd('moveColumns', { sheet: 'Sheet1', col, count: 1, delta: 1 - col }))
      await a.glue.commit()
      await sync(a, b)
      await type(b, 'Sheet1', 'A2', 'theirs')
      await sync(a, b)
      expect(await ua.undo()).toMatchObject({ done: true })
      await expectAll(a, b, { ...start, [`Sheet1!${back}`]: 'theirs' })
    },
  )

  async function columns(t: Tab, command: string, payload: Record<string, number>) {
    t.glue.dispatch(cmd(command, { sheet: 'Sheet1', ...payload }))
    await t.glue.commit()
  }

  it('undoing a move keeps the column that was restored next to it', async () => {
    const [a, b, ua] = await undoTabs()
    const plain = { 'Sheet1!A1': '1', 'Sheet1!B1': '2', 'Sheet1!C1': '3', 'Sheet1!D1': '4' }
    for (const [at, input] of Object.entries(plain)) await type(a, 'Sheet1', at.slice(7), input)
    await columns(a, 'moveColumns', { col: 3, count: 1, delta: 1 })
    await type(a, 'Sheet1', 'E1', '5')
    await sync(a, b)
    await type(b, 'Sheet1', 'E2', 'theirs')
    await sync(a, b)
    await columns(a, 'deleteColumns', { col: 4, count: 2 })
    for (let i = 0; i < 3; i++) expect(await ua.undo()).toMatchObject({ done: true })
    await expectAll(a, b, { ...plain, 'Sheet1!E2': 'theirs' })
  })

  it('undoes a move of two columns after one of them was restored on its own', async () => {
    const [a, b, ua] = await undoTabs()
    const plain = { 'Sheet1!A1': '1', 'Sheet1!B1': '2', 'Sheet1!C1': '3', 'Sheet1!D1': '4' }
    for (const [at, input] of Object.entries(plain)) await type(a, 'Sheet1', at.slice(7), input)
    await columns(a, 'moveColumns', { col: 3, count: 2, delta: -2 })
    await columns(a, 'deleteColumns', { col: 1, count: 2 })
    await ua.undo()
    await columns(a, 'deleteColumns', { col: 2, count: 1 })
    await ua.undo()
    expect(await ua.undo()).toMatchObject({ done: true })
    await expectAll(a, b, plain)
  })

  it.each([
    ['refuses to redo', 'in it', 'B2', { done: false, refused: 'edited' }],
    ['redoes', 'beside it', 'C2', { done: true }],
  ])('%s a column delete after the other tab typed %s', async (_does, _where, at, result) => {
    const [a, b, ua] = await filledTabs()
    a.glue.dispatch(cmd('deleteColumns', { sheet: 'Sheet1', col: 2, count: 1 }))
    await a.glue.commit()
    await ua.undo()
    await sync(a, b)
    await type(b, 'Sheet1', at, 'theirs')
    await sync(a, b)
    expect(await ua.redo()).toMatchObject(result)
    await expectConverged(a, b)
    expect(Object.values(await inputs(a))).toContain('theirs')
  })
})

describe('undo: the old undo bugs (ISSUES #11 #13 #15 #16 #119)', () => {
  it('#11: add then edit a CF rule: two undos, no dead step', async () => {
    const [a, , ua] = await undoTabs()
    const range = { r0: 0, c0: 0, r1: 2, c1: 0 }
    await a.glue.commit()
    const id = a.stores.condFormat.addRule(
      { range, condition: { type: 'gt', value: '1' } },
      'Sheet1',
    )
    await a.glue.commit()
    await a.glue.commit()
    a.stores.condFormat.updateRule(id, { condition: { type: 'gt', value: '5' } }, 'Sheet1')
    await a.glue.commit()
    await a.glue.commit()
    await ua.undo()
    expect(a.stores.condFormat.getRules('Sheet1')).toMatchObject([{ condition: { value: '1' } }])
    await ua.undo()
    expect(a.stores.condFormat.getRules('Sheet1')).toEqual([])
    expect(ua.canUndo()).toBe(false)
  })

  it('#13: a store-only action (protect a range) enables Undo and tells the editor', async () => {
    const [a, , ua] = await undoTabs()
    let changes = 0
    ua.onChange(() => changes++)
    expect(ua.canUndo()).toBe(false)
    a.stores.protection.addRange({ r0: 0, c0: 0, r1: 1, c1: 1 }, '', 'Sheet1')
    await a.glue.commit()
    expect(ua.canUndo()).toBe(true)
    expect(changes).toBeGreaterThan(0)
    await ua.undo()
    expect(a.stores.protection.getRanges('Sheet1')).toEqual([])
    expect(ua.canUndo()).toBe(false)
    expect(ua.canRedo()).toBe(true)
  })

  it('#15: the same font size applied twice (Enter, then blur) is one step', async () => {
    const [a, , ua] = await undoTabs()
    a.stores.formats.applyToRange(['A1'], { fontSize: 18 }, 'Sheet1')
    await a.glue.commit()
    a.stores.formats.applyToRange(['A1'], { fontSize: 18 }, 'Sheet1')
    await a.glue.commit()
    await ua.undo()
    expect(a.stores.formats.snapshot().Sheet1?.cells?.A1).toBeUndefined()
    expect(ua.canUndo()).toBe(false)
  })

  it('#119: the toolbar tracks available steps as formatting is undone and redone', async () => {
    const [a, b, ua] = await undoTabs()
    const shown = toolbar(ua)
    const a1 = () => a.stores.formats.snapshot().Sheet1?.cells?.A1
    await boldItalicStrike(a)
    for (const look of [{ bold: true, italic: true }, { bold: true }, undefined]) {
      expect(shown.undo).toBe(true)
      await ua.undo()
      expect(a1()).toEqual(look)
      expect(shown.redo).toBe(true)
    }
    expect(shown.undo).toBe(false)
    await expectConverged(a, b)

    const looks = [
      { bold: true },
      { bold: true, italic: true },
      { bold: true, italic: true, strikethrough: true },
    ]
    for (const look of looks) {
      expect(shown.redo).toBe(true)
      expect(await ua.redo()).toMatchObject({ done: true })
      expect(a1()).toEqual(look)
    }
    expect(shown).toEqual({ undo: true, redo: false })
    await expectConverged(a, b)
  })

  it('#119: a value, its bold and its fill come off in three undos', async () => {
    const [a, , ua] = await undoTabs()
    const shown = toolbar(ua)
    await type(a, 'Sheet1', 'B2', 'x')
    a.stores.formats.toggleRange(['B2'], 'bold', 'Sheet1')
    await a.glue.commit()
    a.stores.formats.applyToRange(['B2'], { backgroundColor: '#ffff00' }, 'Sheet1')
    await a.glue.commit()
    for (let i = 0; i < 3; i++) {
      expect(shown.undo).toBe(true)
      await ua.undo()
    }
    expect(shown.undo).toBe(false)
    expect(await inputs(a)).toEqual({})
    expect(a.stores.formats.snapshot().Sheet1?.cells?.B2).toBeUndefined()
  })

  it('#16: undo and redo hand back the selection the step was made with', async () => {
    const [a, b] = await twoTabs()
    const { undo: ua, select } = withUndo(a)
    const b3 = { sheet: 'Sheet1', r0: 2, c0: 1, r1: 2, c1: 1 }
    select(b3)
    await type(a, 'Sheet1', 'B3', 'x')
    select({ sheet: 'Sheet1', r0: 9, c0: 3, r1: 9, c1: 3 })
    expect((await ua.undo()).selection).toEqual(b3)
    expect((await ua.redo()).selection).toEqual(b3)
    await sync(a, b)
    await insertRow(b, 1)
    await sync(a, b)
    expect((await ua.undo()).selection).toEqual({ ...b3, r0: 3, r1: 3 })
  })
})

describe('undo: refusals (COLLAB-DESIGN Q17)', () => {
  it('refuses undoing my row insert after the other tab typed in it, and drops the step', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', 'top')
    await type(a, 'Sheet1', 'A2', 'below')
    await insertRow(a, 2)
    await sync(a, b)
    await type(b, 'Sheet1', 'C2', 'theirs')
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: false, refused: 'edited' })
    const after = { 'Sheet1!A1': 'top', 'Sheet1!C2': 'theirs', 'Sheet1!A3': 'below' }
    expect(await inputs(a)).toEqual(after)
    await ua.undo()
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': 'top', 'Sheet1!C2': 'theirs' })
    await expectConverged(a, b)
  })

  it('refuses when the other tab only formatted a cell in my new column', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'C1', 'x')
    a.glue.dispatch(cmd('insertColumns', { sheet: 'Sheet1', col: 2, count: 1 }))
    await a.glue.commit()
    await sync(a, b)
    b.stores.formats.applyToRange(['B4'], { bold: true }, 'Sheet1')
    await b.glue.commit()
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: false, refused: 'edited' })
    expect(await inputs(a)).toEqual({ 'Sheet1!D1': 'x' })
  })

  it('refuses undoing my new sheet after the other tab typed in it', async () => {
    const [a, b, ua] = await undoTabs()
    a.glue.dispatch(cmd('addSheet', { name: 'Two' }))
    await a.glue.commit()
    await sync(a, b)
    await type(b, 'Two', 'A1', 'theirs')
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: false, refused: 'edited' })
    expect(a.client.sheets).toEqual(['Sheet1', 'Two'])
  })

  it('undoes my row insert when the other tab typed elsewhere', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', 'x')
    await insertRow(a, 1)
    await sync(a, b)
    await type(b, 'Sheet1', 'C5', 'theirs')
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: true })
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': 'x', 'Sheet1!C4': 'theirs' })
    await expectConverged(a, b)
  })

  it('refuses undoing my value after the other tab overwrote it, keeps theirs, drops the step', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'C1', '=B4*2')
    await type(a, 'Sheet1', 'B4', '500')
    await sync(a, b)
    await type(b, 'Sheet1', 'B4', '700')
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: false, refused: 'edited' })
    expect(await inputs(a)).toEqual({ 'Sheet1!C1': '=B4*2', 'Sheet1!B4': '700' })
    await ua.undo()
    expect(await inputs(a)).toEqual({ 'Sheet1!B4': '700' })
    await expectConverged(a, b)
  })

  it('my inserted row was deleted by the other tab: undo does nothing and stops there', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'A1', 'x')
    await insertRow(a, 1)
    await sync(a, b)
    b.glue.dispatch(cmd('deleteRows', { sheet: 'Sheet1', row: 1, count: 1 }))
    await b.glue.commit()
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: false, refused: 'edited' })
    expect(await inputs(a)).toEqual({ 'Sheet1!A1': 'x' })
    expect(ua.canUndo()).toBe(true)
  })

  it('refuses undoing my value after the other tab cleared it', async () => {
    const [a, b, ua] = await undoTabs()
    await type(a, 'Sheet1', 'B4', 'old')
    await type(a, 'Sheet1', 'B4', 'mine')
    await sync(a, b)
    await type(b, 'Sheet1', 'B4', '')
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: false, refused: 'edited' })
    expect(await inputs(a)).toEqual({})
    await expectConverged(a, b)
  })

  it('a paste the other tab partly overwrote: undoes the rest, keeps theirs, says so', async () => {
    const [a, b, ua] = await undoTabs()
    a.glue.dispatch(
      cmd('batch', {
        commands: [1, 2, 3].map((row) =>
          cmd('setInput', { sheet: 'Sheet1', row, col: 1, input: `p${row}` }),
        ),
      }),
    )
    await a.glue.commit()
    await sync(a, b)
    await type(b, 'Sheet1', 'A2', 'theirs')
    await sync(a, b)
    expect(await ua.undo()).toMatchObject({ done: true, refused: 'partial' })
    expect(await inputs(a)).toEqual({ 'Sheet1!A2': 'theirs' })
    await expectConverged(a, b)
  })
})
