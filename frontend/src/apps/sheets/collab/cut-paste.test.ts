import { expect, it } from 'vitest'

import { createClipboard } from '../engine/clipboard'
import type { Rect } from '../engine/types'
import { parseCellId } from '../utils/cells'
import { cmd, displays, inputs, openTab, sync, type Tab } from './test-tabs'
import { createUndo } from './undo'

function write(t: Tab, sheet: string, map: Record<string, string>) {
  for (const [id, input] of Object.entries(map)) {
    const p = parseCellId(id)!
    t.glue.dispatch(cmd('setInput', { sheet, row: p.row + 1, col: p.col + 1, input }))
  }
}

const read = (t: Tab) => async (sheet: string, rect: Rect) => {
  const res = await t.client.readViewport({
    sheet,
    r1: rect.r0 + 1,
    c1: rect.c0 + 1,
    r2: rect.r1 + 1,
    c2: rect.c1 + 1,
    includeInputs: true,
  })
  return { inputs: res.inputs ?? [], displays: res.values }
}

const formulas = (t: Tab) => () =>
  Promise.all(
    t.client.sheets.map(async (sheet) => ({
      sheet,
      cells: (await t.client.formulaCells({ sheet })).cells,
    })),
  )

async function setup(sheets: Record<string, Record<string, string>>) {
  const a = await openTab('A')
  for (const [sheet, cells] of Object.entries(sheets)) {
    if (sheet !== 'Sheet1') a.glue.dispatch(cmd('addSheet', { name: sheet }))
    write(a, sheet, cells)
  }
  await a.glue.commit()
  const b = await openTab('B', a.doc)
  a.outbox.length = 0
  const undo = createUndo({ doc: a.doc, glue: a.glue, getSelection: () => null })
  let current = 'Sheet1'
  const clipboard = createClipboard({
    cells: { read: read(a), write: (sheet, map) => write(a, sheet, map), formulas: formulas(a) },
    getCurrentSheet: () => current,
  })
  async function paste(to: string, kind?: 'all' | 'formulas' | 'values', dest?: string) {
    const [sheet = '', id = ''] = to.split('!')
    current = sheet
    await clipboard.paste(id, null, kind, dest ? rect(dest) : null)
    await a.glue.commit()
    await sync(a, b)
  }
  return { a, b, undo, clipboard, paste }
}

function rect(range: string): Rect {
  const [from = '', to = from] = range.split(':')
  const [p, q] = [parseCellId(from)!, parseCellId(to)!]
  return { r0: p.row, c0: p.col, r1: q.row, c1: q.col }
}

const numbers = { A1: '1', A2: '2', A3: '3', A4: '4', A5: '5' }

it('a cut formula keeps its references and the formulas that used it follow', async () => {
  const { a, b, undo, clipboard, paste } = await setup({
    Sheet1: { ...numbers, A6: '=SUM(A1:A5)', C1: '=A6+$A$6+A5', C2: '="A6"&A6', C3: '=SUM(A1:A6)' },
    'My data': { A1: '=Sheet1!A6*2', A6: '9', B1: '=A6' },
  })
  const before = await inputs(a)
  await clipboard.cut(rect('A6'))
  await paste('Sheet1!H4')
  const after = {
    ...Object.fromEntries(Object.entries(before).filter(([id]) => id !== 'Sheet1!A6')),
    'Sheet1!H4': '=SUM(A1:A5)',
    'Sheet1!C1': '=H4+$H$4+A5',
    'Sheet1!C2': '="A6"&H4',
    'My data!A1': '=Sheet1!H4*2',
  }
  expect(await inputs(a)).toEqual(after)
  expect(await inputs(b)).toEqual(after)
  expect((await displays(b))['My data!A1']).toBe('30')

  await undo.undo()
  await sync(a, b)
  expect(await inputs(a)).toEqual(before)
  expect(await inputs(b)).toEqual(before)
  expect(undo.canUndo()).toBe(false)
})

it('a cut to another sheet keeps every formula reading the same cells', async () => {
  const { a, b, clipboard, paste } = await setup({
    Sheet1: { ...numbers, B1: '=A1*10', B2: '=B1+A5', C1: '=SUM(B1:B2)', C2: "='My data'!D1" },
    'My data': { A1: '=SUM(Sheet1!B1:B2)', D1: '7' },
  })
  await clipboard.cut(rect('B1:B2'))
  await paste('My data!F5')
  const after = {
    ...Object.fromEntries(Object.entries(numbers).map(([id, v]) => [`Sheet1!${id}`, v])),
    'Sheet1!C1': "=SUM('My data'!F5:F6)",
    'Sheet1!C2': "='My data'!D1",
    'My data!A1': "=SUM('My data'!F5:F6)",
    'My data!D1': '7',
    'My data!F5': '=Sheet1!A1*10',
    'My data!F6': '=F5+Sheet1!A5',
  }
  expect(await inputs(a)).toEqual(after)
  expect(await inputs(b)).toEqual(after)
  expect((await displays(b))['Sheet1!C1']).toBe('25')
})

it('a range follows only when all of it moved', async () => {
  const { a, clipboard, paste } = await setup({
    Sheet1: { ...numbers, C1: '=SUM(A1:A3)', C2: '=SUM(A1:A5)', C3: '=SUM(A:A)' },
  })
  await clipboard.cut(rect('A1:A3'))
  await paste('Sheet1!E2')
  expect(await inputs(a)).toMatchObject({
    'Sheet1!C1': '=SUM(E2:E4)',
    'Sheet1!C2': '=SUM(A1:A5)',
    'Sheet1!C3': '=SUM(A:A)',
  })
})

it('a whole-column reference follows a cut column', async () => {
  const { a, clipboard, paste } = await setup({
    Sheet1: { ...numbers, C1: '=SUM(A:A)', C2: '=SUM($A:$B)', C3: '=SUM(1:1)' },
  })
  await clipboard.cut({ ...rect('A1:A9'), mode: 'col' })
  await paste('Sheet1!E1')
  expect(await inputs(a)).toMatchObject({
    'Sheet1!C1': '=SUM(E:E)',
    'Sheet1!C2': '=SUM($A:$B)',
    'Sheet1!C3': '=SUM(1:1)',
  })
})

it('a copied formula shifts and leaves other formulas alone', async () => {
  const { a, clipboard, paste } = await setup({
    Sheet1: { ...numbers, B6: '=SUM(A1:A5)', C1: '=B6' },
  })
  await clipboard.copy(rect('B6'))
  await paste('Sheet1!C7')
  expect(await inputs(a)).toMatchObject({
    'Sheet1!B6': '=SUM(A1:A5)',
    'Sheet1!C1': '=B6',
    'Sheet1!C7': '=SUM(B2:B6)',
  })
})
