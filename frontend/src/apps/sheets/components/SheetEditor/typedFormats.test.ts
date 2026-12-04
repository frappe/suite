import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import { createGlue } from '../../collab/glue'
import { displays, makeStores, openTab, sync, type Tab } from '../../collab/test-tabs'
import { typedInputs } from '../../collab/typed-inputs'
import type { ClientOptions } from '../../core/client'
import { createClipboard } from '../../engine/clipboard'
import { createSortFilter } from '../../engine/sortFilter'
import type { Rect } from '../../engine/types'
import { cellId } from '../../utils/cells'
import { applyNumberFmt } from '../../utils/format-number'
import { useSortFilter } from './useSortFilter.js'
import { useSplitText } from './useSplitText.js'
import { useWorkbook } from './useWorkbook.js'

vi.mock('../../core/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/client')>()
  const { createWorkerHost } = await import('../../core/worker')
  const workerPort = () => {
    const host = createWorkerHost()
    const port: NonNullable<ClientOptions['port']> = {
      onmessage: null,
      postMessage(message) {
        const sent = structuredClone(message)
        setTimeout(() => port.onmessage?.(fromPartial({ data: host.handle(sent) })), 0)
      },
    }
    return port
  }
  return {
    ...actual,
    createWorkbookClient: (o: ClientOptions = {}) =>
      actual.createWorkbookClient({ ...o, port: o.port ?? workerPort() }),
  }
})

async function editor() {
  const doc = new Y.Doc()
  const stores = makeStores()
  const book = useWorkbook({
    currentSheet: ref('Sheet1'),
    namedRanges: () => stores.namedRanges,
    getGrid: () => null,
    sheetNames: () => ['Sheet1'],
    syncNames: () => {},
    onVersion: () => {},
    onUsedExtent: () => {},
    onCrash: () => {},
    numberFormatOf: (id: string, sheet: string) => stores.formats.get(id, sheet).numberFormat,
  })
  await book.startEngine()
  const client = book.engineClient()!
  const glue = createGlue({ doc, client, stores })
  await glue.load()
  book.setRoute(
    (c: unknown) => glue.dispatch(c),
    (sheet: string) => typedInputs(doc, sheet),
  )
  const tab: Tab = { name: 'editor', doc, client, stores, glue, outbox: [] }
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== glue.remoteOrigin) tab.outbox.push(update)
  })
  const type = async (id: string, value: string, isTypedOver = false) => {
    await client.idle()
    await vi.waitFor(() => expect(book.inputAt(id)).toBeDefined())
    book.typeInputs('Sheet1', { [id]: value }, isTypedOver)
    await glue.commit()
  }
  return { book, tab, type }
}

async function shown(t: Tab) {
  const out: Record<string, unknown> = {}
  for (const [key, text] of Object.entries(await displays(t))) {
    const id = key.split('!')[1]!
    out[id] = applyNumberFmt(text, t.stores.formats.get(id).numberFormat)
  }
  return out
}

async function expectEverywhere(tab: Tab, other: Tab, expected: Record<string, string>) {
  await sync(tab, other)
  expect(await shown(tab)).toEqual(expected)
  expect(await shown(other)).toEqual(expected)
  expect(await shown(await openTab('reload', tab.doc))).toEqual(expected)
}

describe('a typed $5, 50% or date', () => {
  it('stays after the cell is opened and left as it was, here, in a second tab and after a reload', async () => {
    const { book, tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    const typed = {
      A1: '50%',
      A2: '$5',
      A3: '1/15/2026',
      A4: '-12.50%',
      A5: '₹1,234.50',
      A6: '7€',
      A7: '1,234',
    }
    for (const [id, text] of Object.entries(typed)) await type(id, text)
    await tab.client.idle()
    await vi.waitFor(() => expect(book.inputAt('A1')).toBe('0.5'))
    for (const id of Object.keys(typed)) await type(id, book.inputAt(id))
    await expectEverywhere(tab, other, typed)
  })

  it('keeps its format when a new number is typed over it', async () => {
    const { tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    await type('A1', '50%')
    await type('A2', '$5')
    await type('A3', '₹5.50')
    await type('A1', '0.6')
    await type('A2', '1234.5')
    await type('A3', '-7')
    await expectEverywhere(tab, other, { A1: '60%', A2: '$1,234.50', A3: '-₹7.00' })
  })

  it('is not read into a large plain number', async () => {
    const { tab, type } = await editor()
    await type('A1', '919876543210')
    await type('A1', '42')
    expect(await shown(tab)).toEqual({ A1: '42' })
  })

  it('stays when a number is replaced or pasted over it, and text stays text', async () => {
    const { book, tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    await type('A1', '$5')
    await type('A2', "'$5")
    await book.overwriteInputs('Sheet1', { A1: '7', A2: '7', A3: '7' })
    await tab.glue.commit()
    await expectEverywhere(tab, other, { A1: '$7', A2: '7', A3: '7' })
  })

  it('is found in a selection that reaches past the data, or misses it', async () => {
    const { book, type } = await editor()
    await type('A1', '$5')
    const column = { r0: 0, c0: 0, r1: 99999, c1: 0 }
    expect(await book.readUsedFormats(column, 'Sheet1')).toEqual({ A1: '$#,##0' })
    expect(await book.readUsedFormats({ ...column, c0: 3, c1: 3 }, 'Sheet1')).toEqual({})
  })

  it('moves with its row in a sort, and leaves nothing behind', async () => {
    const { book, tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    await type('A1', '3')
    await type('B1', '15%')
    await type('A2', '2')
    await type('B2', '7')
    await type('A3', '1')
    await type('B3', '2026-01-15')
    await sync(tab, other)

    const { formats } = tab.stores
    const { applySort } = useSortFilter(
      fromPartial({
        sortFilter: createSortFilter({ read: book.readRect, write: book.writeInputs }),
        currentSheet: ref('Sheet1'),
        renderVersion: ref(0),
        gridWrapRef: ref(null),
        getGrid: () => null,
        formats,
        captureFormatsRange: (rect: Rect) => {
          const out: Record<string, object> = {}
          for (let r = rect.r0; r <= rect.r1; r++)
            for (let c = rect.c0; c <= rect.c1; c++)
              out[cellId(r, c)] = formats.getCellFormat(cellId(r, c))
          return out
        },
        pushEditOp: () => {},
      }),
    )
    await applySort({ rect: { r0: 0, c0: 0, r1: 2, c1: 1 }, col: 0, dir: 'asc' })
    await tab.glue.commit()
    await expectEverywhere(tab, other, {
      A1: '1',
      B1: '2026-01-15',
      A2: '2',
      B2: '7',
      A3: '3',
      B3: '15%',
    })
  })
})

describe('a date shown as 25/12/2026 and a number with more than 15 digits', () => {
  it('keep their value when left as they were, copied and reloaded', async () => {
    const { book, tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    const { formats } = tab.stores
    formats.set('A1', { numberFormat: 'date:dmy' })
    const typed = { A1: '12/25/2026', A2: '1234567890123456', A3: '0.30000000000000004' }
    for (const [id, text] of Object.entries(typed)) await type(id, text)
    await tab.client.idle()
    await vi.waitFor(() => expect(book.inputAt('A3')).toBeTruthy())
    for (const id of Object.keys(typed)) await type(id, book.inputAt(id))

    const clipboard = createClipboard({
      cells: {
        read: book.readRect,
        write: book.writeInputs,
        overwrite: book.overwriteInputs,
        formulas: book.readFormulas,
      },
      getCurrentSheet: () => 'Sheet1',
      formats,
    })
    await clipboard.copy({ r0: 0, c0: 0, r1: 2, c1: 0 })
    await clipboard.paste('B1')
    await type('C1', '=ISNUMBER(B1)')
    await type('C2', '=B2&""')
    await type('C3', '=B3&""')
    await tab.glue.commit()
    await expectEverywhere(tab, other, {
      A1: '25/12/2026',
      B1: '25/12/2026',
      C1: 'TRUE',
      A2: '1.23457E+15',
      B2: '1.23457E+15',
      C2: '1234567890123456',
      A3: '0.3',
      B3: '0.3',
      C3: '0.30000000000000004',
    })
  })
})

describe('a number typed in a cell that shows percent', () => {
  it('is a percentage, also in an empty cell', async () => {
    const { tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    for (const id of ['B1', 'B2']) tab.stores.formats.set(id, { numberFormat: 'percentage:0' })
    await type('A1', '15%')
    await type('A2', '15%')
    await type('B1', '0.15')
    await type('A1', '20', true)
    await type('A2', '0.2', true)
    await type('A3', '15%')
    await type('A3', '20')
    await type('A4', '=1/2')
    await type('B3', '20')
    for (const id of ['A4', 'B3']) tab.stores.formats.set(id, { numberFormat: 'percentage:0' })
    await type('A4', '20')
    await type('B3', '20', true)
    await type('B1', '20', true)
    await type('B2', '-7')
    await expectEverywhere(tab, other, {
      A1: '20%',
      A2: '20%',
      A3: '20%',
      A4: '20%',
      B1: '20%',
      B2: '-7%',
      B3: '20%',
    })
  })

  it('is a fraction when the cell is opened and its 1.5 is edited', async () => {
    const { tab, type } = await editor()
    await type('A1', '150%')
    await type('A1', '1.6')
    expect(await shown(tab)).toEqual({ A1: '160%' })
  })
})

describe('split text to columns', () => {
  it('leaves typed formats as they were when it is cancelled', async () => {
    const { book, tab, type } = await editor()
    const other = await openTab('other', tab.doc)
    const typed = { A1: 'a,b', B1: '50%', A2: '$5', A3: '1,234', B3: 'x,y', C3: '$7' }
    for (const [id, text] of Object.entries(typed)) await type(id, text)
    const split = useSplitText(
      fromPartial({
        readTyped: book.readTyped,
        writeInputs: book.writeInputs,
        getGrid: () => ({ getSelection: () => ({ r0: 0, c0: 0, r1: 2, c1: 1 }) }),
        contextMenu: { open: true },
        currentSheet: ref('Sheet1'),
        pushEditOp: () => {},
      }),
    )
    split.doSplitTextToColumns()
    await vi.waitFor(() => expect(split.splitText.current).toBeTruthy())
    await tab.glue.commit()
    expect(await shown(tab)).toEqual({
      A1: 'a',
      B1: '50%',
      A2: '$5',
      A3: '1,234',
      B3: 'x',
      C3: 'y',
    })
    split.onSplitCancel()
    await tab.glue.commit()
    await expectEverywhere(tab, other, typed)
  })
})
