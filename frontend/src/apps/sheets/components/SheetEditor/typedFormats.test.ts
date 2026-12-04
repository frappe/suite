import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import { createGlue } from '../../collab/glue'
import { displays, makeStores, openTab, sync, type Tab } from '../../collab/test-tabs'
import type { ClientOptions } from '../../core/client'
import { createSortFilter } from '../../engine/sortFilter'
import type { Rect } from '../../engine/types'
import { cellId } from '../../utils/cells'
import { applyNumberFmt } from '../../utils/format-number'
import { useSortFilter } from './useSortFilter.js'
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
  })
  await book.startEngine()
  const client = book.engineClient()!
  const glue = createGlue({ doc, client, stores })
  await glue.load()
  book.setRoute((c: unknown) => glue.dispatch(c))
  const tab: Tab = { name: 'editor', doc, client, stores, glue, outbox: [] }
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== glue.remoteOrigin) tab.outbox.push(update)
  })
  const type = async (id: string, value: string) => {
    await client.idle()
    await vi.waitFor(() => expect(book.inputAt(id)).toBeDefined())
    book.typeInputs('Sheet1', { [id]: value })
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
