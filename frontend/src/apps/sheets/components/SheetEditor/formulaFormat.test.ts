import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import { createGlue } from '../../collab/glue'
import { displays, makeStores, openTab, sync, type Tab } from '../../collab/test-tabs'
import { typedInputs } from '../../collab/typed-inputs'
import { createUndo } from '../../collab/undo'
import type { ClientOptions } from '../../core/client'
import { applyNumberFmt } from '../../utils/format-number'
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

const SHEETS = ['Sheet1', 'Costs']

async function editor() {
  const doc = new Y.Doc()
  const stores = makeStores()
  const book = useWorkbook({
    currentSheet: ref('Sheet1'),
    namedRanges: () => stores.namedRanges,
    getGrid: () => null,
    sheetNames: () => SHEETS,
    syncNames: () => {},
    onVersion: () => {},
    onUsedExtent: () => {},
    onCrash: () => {},
    numberFormatOf: (id: string, sheet: string) => stores.formats.get(id, sheet).numberFormat,
    setNumberFormat: (id: string, sheet: string, numberFormat: string) =>
      stores.formats.set(id, { numberFormat }, sheet),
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
  const type = async (cells: Record<string, string>) => {
    await client.idle()
    await book.typeInputs('Sheet1', cells, true)
    await glue.commit()
    await client.idle()
  }
  const look = async (ids: string[]) => {
    for (let tries = 0; tries < 50; tries++) {
      if (ids.every((id) => book.isNumberAt(id, 'Sheet1') !== undefined)) return
      await client.idle()
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  const format = async (id: string, numberFormat: string | null) => {
    if (numberFormat) stores.formats.set(id, { numberFormat }, 'Sheet1')
    else stores.formats.clear(id, 'Sheet1')
    await glue.commit()
  }
  return { tab, type, format, look }
}

async function shown(t: Tab, id: string) {
  const text = (await displays(t))[`Sheet1!${id}`]
  return applyNumberFmt(text, t.stores.formats.get(id, 'Sheet1').numberFormat)
}

const numberFormat = (t: Tab, id: string) => t.stores.formats.get(id, 'Sheet1').numberFormat

async function everywhere(t: Tab, id: string) {
  const other = await openTab('other', t.doc)
  await sync(t, other)
  const reopened = await openTab('reopened', t.doc)
  return Promise.all([t, other, reopened].map((tab) => shown(tab, id)))
}

describe('a typed formula takes the number format of the first cell it uses that has one', () => {
  it('stores it on the cell, so a second tab and a reopened sheet show the same', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '5' })
    await format('A1', 'currency:USD:2')
    await type({ B1: '=A1*2' })
    expect(numberFormat(tab, 'B1')).toBe('currency:USD:2')
    expect(await everywhere(tab, 'B1')).toEqual(['$10.00', '$10.00', '$10.00'])
  })

  it('keeps it when the format of the source cell changes later', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '5' })
    await format('A1', 'currency:USD:2')
    await type({ B1: '=A1*2' })
    await format('A1', 'percentage:0')
    expect(numberFormat(tab, 'B1')).toBe('currency:USD:2')
    expect(await everywhere(tab, 'B1')).toEqual(['$10.00', '$10.00', '$10.00'])
  })

  it('stays removed after Clear formatting, also after a reload', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '5' })
    await format('A1', 'percentage:0')
    await type({ B1: '=A1*2' })
    expect(numberFormat(tab, 'B1')).toBe('percentage:0')
    await format('B1', null)
    expect(await everywhere(tab, 'B1')).toEqual(['10', '10', '10'])
  })

  it('goes away with the formula on undo, and comes back on redo', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '5' })
    await format('A1', 'currency:USD:2')
    const undo = createUndo({ doc: tab.doc, glue: tab.glue })
    await type({ B1: '=A1*2' })
    expect(numberFormat(tab, 'B1')).toBe('currency:USD:2')
    await undo.undo()
    expect(numberFormat(tab, 'B1')).toBeUndefined()
    await undo.redo()
    expect(numberFormat(tab, 'B1')).toBe('currency:USD:2')
  })

  it('takes the first cell with a format, from another sheet too', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '5', A2: '2' })
    await format('A2', 'number:3')
    tab.stores.formats.set('C3', { numberFormat: 'currency:EUR:2' }, 'Costs')
    await type({ B1: '=A1+A2', B2: '=SUM(costs!C3:C9)*A2' })
    expect(numberFormat(tab, 'B1')).toBe('number:3')
    expect(numberFormat(tab, 'B2')).toBe('currency:EUR:2')
  })

  it('takes the typed format of the first cell when a later cell has a Format-menu format', async () => {
    const { tab, type, format, look } = await editor()
    await type({ A1: '$5', A2: '7' })
    await format('A2', 'percentage:0')
    await look(['A1', 'A2'])
    await type({ B1: '=A1+A2', B2: '=SUM(A1:A2)' })
    expect(numberFormat(tab, 'B1')).toBeUndefined()
    expect(numberFormat(tab, 'B2')).toBeUndefined()
    expect(await everywhere(tab, 'B1')).toEqual(['$12', '$12', '$12'])
  })

  it.each([['=SUM(A:A)'], ['=SUM(A1:A1000)']])(
    'gives %s the same format whether the column was on screen or not',
    async (formula) => {
      const results = []
      for (const isOnScreen of [true, false]) {
        const { tab, type, format, look } = await editor()
        await type({ A1: 'Amount', A2: '1,234,567', A3: '2500000' })
        await format('A3', 'number:in')
        if (isOnScreen) await look(['A1', 'A2', 'A3'])
        await type({ B1: formula })
        results.push([numberFormat(tab, 'B1'), ...(await everywhere(tab, 'B1'))])
      }
      expect(results[1]).toEqual(results[0])
      expect(results[0]).toEqual([undefined, '3734567', '3734567', '3734567'])
    },
  )

  it.each([
    ['=LEN(A1)', 'a function that does not return an amount'],
    ['=10/A1', 'a cell it divides by'],
    ['=A1>2', 'a comparison'],
    ['=A1&"x"', 'text'],
  ])('leaves %s plain: %s', async (formula) => {
    const { tab, type, format } = await editor()
    await type({ A1: '5' })
    await format('A1', 'currency:USD:2')
    await type({ B1: formula })
    expect(numberFormat(tab, 'B1')).toBeUndefined()
  })

  it('leaves the days between two dates plain', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '46000', A2: '46010' })
    await format('A1', 'date:short')
    await format('A2', 'date:short')
    await type({ B1: '=A2-A1', B2: '=A2+1' })
    expect(numberFormat(tab, 'B1')).toBeUndefined()
    expect(numberFormat(tab, 'B2')).toBe('date:short')
  })

  it('keeps the format a cell already has', async () => {
    const { tab, type, format } = await editor()
    await type({ A1: '5' })
    await format('A1', 'currency:USD:2')
    await format('B1', 'number:1')
    await type({ B1: '=A1*2' })
    expect(numberFormat(tab, 'B1')).toBe('number:1')
  })
})
