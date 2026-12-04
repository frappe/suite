import { expect, it } from 'vitest'

import { cmd, displays, docInputs, inputs, openTab, sync, type, type Tab } from './test-tabs'
import { createUndo } from './undo'

const typed = {
  B2: "'007",
  B3: "'=A1",
  B4: "'25%",
  B5: "'12345678901234567890",
  B6: '1234567890123456',
  B7: '=B6-1234567890123000',
}

async function setup(cells: Record<string, string>) {
  const a = await openTab('A')
  for (const [id, input] of Object.entries(cells)) await type(a, 'Sheet1', id, input)
  const b = await openTab('B', a.doc)
  a.outbox.length = 0
  return { a, b, undo: createUndo({ doc: a.doc, glue: a.glue, getSelection: () => null }) }
}

const at = (cells: Record<string, string>) =>
  Object.fromEntries(Object.entries(cells).map(([id, v]) => [`Sheet1!${id}`, v]))

async function everywhere(a: Tab, b: Tab, check: (t: Tab) => Promise<void>) {
  for (const t of [a, b, await openTab('reload', a.doc)]) await check(t)
}

it.each([
  ['adding a row', 'insertRows', { row: 1, count: 1 }, 'B', 3],
  ['deleting a row', 'deleteRows', { row: 1, count: 1 }, 'B', 1],
  ['adding a column', 'insertColumns', { col: 1, count: 1 }, 'C', 2],
  ['deleting a column', 'deleteColumns', { col: 1, count: 1 }, 'A', 2],
  ['moving a column', 'moveColumns', { col: 2, count: 1, delta: 2 }, 'D', 2],
  ['moving rows', 'moveRows', { row: 2, count: 6, delta: 3 }, 'B', 5],
])('%s keeps typed text and long numbers', async (_, op, payload, col, top) => {
  const { a, b, undo } = await setup(typed)
  const before = [await displays(a), docInputs(a)]
  const shown = ['007', '=A1', '25%', '12345678901234567890', '1.23457E+15', '456']

  a.glue.dispatch(cmd(op, { sheet: 'Sheet1', ...payload }))
  await a.glue.commit()
  await sync(a, b)
  await everywhere(a, b, async (t) => {
    expect(await displays(t)).toEqual(
      at(Object.fromEntries(shown.map((v, i) => [col + (top + i), v]))),
    )
    expect((await inputs(t))[`Sheet1!${col}${top + 1}`]).toBe("'=A1")
  })

  await undo.undo()
  await sync(a, b)
  await everywhere(a, b, async (t) => expect([await displays(t), docInputs(t)]).toEqual(before))
})

it.each([
  ['the first column to the end', 2, 3, 'B', 'E', '15'],
  ['the last column to the start', 5, -3, 'B', 'E', '15'],
  ['a middle column to the end', 3, 2, 'B', 'E', '15'],
  ['the first column out of it', 2, 4, 'B', 'D', '14'],
  ['a column after it to the front', 6, -5, 'C', 'F', '15'],
])('a sum keeps the cells it covered: moving %s', async (_, col, delta, first, last, sum) => {
  const sums = { H1: '=SUM(B2:E2)', H2: '=SUM($B2:E$2)', H3: '=SUM(B:E)' }
  const { a, b } = await setup({ B2: '1', C2: '2', D2: '4', E2: '8', F2: '16', ...sums })
  a.glue.dispatch(cmd('moveColumns', { sheet: 'Sheet1', col, count: 1, delta }))
  await a.glue.commit()
  await sync(a, b)
  await everywhere(a, b, async (t) => {
    expect(await inputs(t)).toMatchObject(
      at({
        H1: `=SUM(${first}2:${last}2)`,
        H2: `=SUM($${first}2:${last}$2)`,
        H3: `=SUM(${first}:${last})`,
      }),
    )
    expect(await displays(t)).toMatchObject(at({ H1: sum, H2: sum, H3: sum }))
  })
})

it('undoing a column moved right puts the columns and the sum back', async () => {
  const { a, b, undo } = await setup({ B2: '1', C2: '2', D2: '4', H1: '=SUM(B2:D2)' })
  const before = await inputs(a)
  a.glue.dispatch(cmd('moveColumns', { sheet: 'Sheet1', col: 2, count: 1, delta: 2 }))
  await a.glue.commit()
  await undo.undo()
  await sync(a, b)
  for (const t of [a, b]) expect(await inputs(t)).toEqual(before)
})

it('a deleted or covered text does not come back when a row is added', async () => {
  const { a, b } = await setup({ B2: "'007", C4: "'x", D1: '=COUNTA(B2:B3)', D2: '=SUM(B4:D4)' })
  for (const range of [
    { r1: 2, c1: 2, r2: 2, c2: 2 },
    { r1: 4, c1: 3, r2: 4, c2: 3 },
  ])
    a.glue.dispatch(cmd('clearContents', { sheet: 'Sheet1', range }))
  await type(a, 'Sheet1', 'B4', '=SEQUENCE(1,3)')
  await sync(a, b)
  a.glue.dispatch(cmd('insertRows', { sheet: 'Sheet1', row: 1, count: 1 }))
  await a.glue.commit()
  await sync(a, b)
  for (const t of [a, b])
    expect(await displays(t)).toMatchObject(at({ B5: '1', C5: '2', D2: '0', D3: '6' }))
})
