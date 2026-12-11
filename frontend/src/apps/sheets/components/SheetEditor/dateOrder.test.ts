import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import { agentAnswer, valuesAnswer } from '../../collab/agent'
import { createGlue } from '../../collab/glue'
import { docToHtml } from '../../collab/html'
import { isDocDayFirst, setDateOrder } from '../../collab/schema'
import { displays, docInputs, makeStores, openTab, sync, type Tab } from '../../collab/test-tabs'
import { typedInputs } from '../../collab/typed-inputs'
import { createUndo } from '../../collab/undo'
import type { ClientOptions } from '../../core/client'
import { dateSerial, fromDayFirst, toDayFirst } from '../../core/date-order'
import { createClipboard } from '../../engine/clipboard'
import { insertMap } from '../../engine/ref-remap'
import { createSortFilter } from '../../engine/sortFilter'
import { insertedLineCopy, insertedLineFormats } from '../../engine/typed-formats'
import { cellId } from '../../utils/cells'
import { applyNumberFmt } from '../../utils/format-number'
import { useExportImport } from './useExportImport.js'
import { useWorkbook } from './useWorkbook.js'

vi.mock('frappe-ui', () => ({
  toast: { info: vi.fn(), error: vi.fn(), loading: vi.fn(), success: vi.fn(), dismiss: vi.fn() },
}))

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

const SHEET = 'Sheet1'

async function editor(order: 'dmy' | 'mdy', from?: Y.Doc) {
  const doc = new Y.Doc()
  if (from) Y.applyUpdate(doc, Y.encodeStateAsUpdate(from))
  else setDateOrder(doc, order)
  const stores = makeStores()
  const isDayFirst = () => isDocDayFirst(doc)
  const book = useWorkbook({
    currentSheet: ref(SHEET),
    namedRanges: () => stores.namedRanges,
    getGrid: () => null,
    sheetNames: () => [SHEET],
    syncNames: () => {},
    onVersion: () => {},
    onUsedExtent: () => {},
    onCrash: () => {},
    numberFormatOf: (id: string, sheet: string) => stores.formats.get(id, sheet).numberFormat,
    isDayFirst,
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
    book.typeInputs(SHEET, cells, true)
    await glue.commit()
  }
  const column = async (count: number) => {
    const read = await book.readRect(SHEET, { r0: 0, c0: 0, r1: count - 1, c1: 0 })
    return { inputs: read.inputs.flat(), shown: read.displays.flat() }
  }
  return { book, tab, type, column, isDayFirst }
}

const A1 = { r0: 0, c0: 0, r1: 0, c1: 0 }

describe('a day-first sheet', () => {
  it('reads typed dates day first, and shows and edits them that way, here and after a reload', async () => {
    const { book, tab, type, column } = await editor('dmy')
    await type({ A1: '25/12/2026', A2: '25-12-2026', A3: '25 Dec 2026', A4: '3/4/2026' })
    await type({ A5: '2026-12-25', A6: '12/25/2026', A7: '=A4+1', A8: '=MONTH(A4)' })
    const shown = ['25/12/2026', '25-12-2026', '25/12/2026', '3/4/2026']
    const others = ['2026-12-25', '12/25/2026', '4/4/2026', '4']
    expect((await column(8)).shown).toEqual([...shown, ...others])
    expect((await column(6)).inputs).toEqual([...shown, '2026-12-25', '12/25/2026'])
    const { numbers } = await book.readRect(SHEET, { ...A1, r1: 7 }, { numbers: true })
    expect([...numbers!]).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A7', 'A8'])
    const reload = await editor('dmy', tab.doc)
    expect(await reload.column(8)).toEqual(await column(8))
  })

  it('shows a typed date day first before the engine answers', async () => {
    const { book } = await editor('dmy')
    book.writeInputs(SHEET, { A1: '25/12/2026' })
    expect(book.displayValue('A1')).toBe('25/12/2026')
  })

  it('finds and formats dates as they are shown', async () => {
    const { book, type } = await editor('dmy')
    await type({ A1: '25/12/2026' })
    expect(await book.findCells(SHEET, '25/12')).toEqual([{ row: 1, col: 1, input: '25/12/2026' }])
    expect(applyNumberFmt('3/4/2026', 'date:long', true)).toBe('3 Apr 2026')
    expect(applyNumberFmt('3/4/2026', 'date', true)).toBe('03/04/2026')
    const { numFmts } = await book.readRect(SHEET, A1, { numFmts: true })
    expect(numFmts).toEqual([['dd/mm/yyyy']])
  })

  it('sorts by date', async () => {
    const { book, tab, type, column } = await editor('dmy')
    await type({ A1: '5/1/2027', A2: '25/12/2026', A3: '3/4/2026' })
    const sorter = createSortFilter({ read: book.readRect, write: book.writeInputs }, () => true)
    await sorter.sortRows({ ...A1, r1: 2 }, 0, 'asc', SHEET)
    await tab.glue.commit()
    expect((await column(3)).shown).toEqual(['3/4/2026', '25/12/2026', '5/1/2027'])
  })

  it('reads and writes the same way through the API', async () => {
    const doc = new Y.Doc()
    const write = {
      kind: 'sheets',
      timeZone: 'Asia/Kolkata',
      sheets: [{ name: SHEET, rows: [['25/12/2026', '3/4/2026', '=B1+1']] }],
    }
    const made = agentAnswer({ write, client: 7 }, [])
    Y.applyUpdate(doc, Buffer.from(fromPartial<{ update: string }>(made).update, 'base64'))
    const parts = [Y.encodeStateAsUpdate(doc)]
    expect(agentAnswer({ read: true }, parts)).toEqual({ sheets: write.sheets })
    expect(await valuesAnswer(parts)).toEqual({
      sheets: [{ name: SHEET, rows: [['25/12/2026', '3/4/2026', '4/4/2026']] }],
    })
    expect(docToHtml(doc)).toContain('<td>25/12/2026</td><td>3/4/2026</td>')
  })
})

describe('changing the date order', () => {
  const typed = { A1: '3/4/2026', A2: '12/25/2026', A3: '25/12/2026', A4: "'3/4/2026" }

  async function changed() {
    const sheet = await editor('mdy')
    await sheet.type(typed)
    await sheet.type({ B1: '=MONTH(A1)' })
    const before = docInputs(sheet.tab)
    setDateOrder(sheet.tab.doc, 'dmy', sheet.tab.glue.localOrigin)
    sheet.book.refreshShown()
    return { ...sheet, before }
  }

  it('keeps every date, and shows it in the new order, here and in another tab', async () => {
    const { tab, column, before } = await changed()
    const other = await openTab('other', tab.doc)
    expect((await column(4)).shown).toEqual(['4/3/2026', '25/12/2026', '25/12/2026', '3/4/2026'])
    await sync(tab, other)
    expect(docInputs(other)).toEqual(before)
    expect((await displays(other))[`${SHEET}!B1`]).toBe('3')
    expect(isDocDayFirst(other.doc)).toBe(true)
  })

  it('keeps every date when the cells are written back as they read', async () => {
    const { book, tab, column, before } = await changed()
    const { inputs } = await column(4)
    book.writeInputs(SHEET, Object.fromEntries(inputs.map((v, i) => [`A${i + 1}`, v])))
    await tab.glue.commit()
    expect(docInputs(tab)).toEqual(before)
  })

  it('keeps a date copied before the change and pasted after it', async () => {
    const { book, tab, type, isDayFirst } = await editor('mdy')
    await type({ A1: '3/4/2026' })
    const clipboard = createClipboard({
      cells: {
        read: book.readRect,
        write: book.writeInputs,
        overwrite: book.overwriteInputs,
        formulas: async () => [],
      },
      getCurrentSheet: () => SHEET,
    })
    await clipboard.copy(A1)
    setDateOrder(tab.doc, 'dmy', tab.glue.localOrigin)
    clipboard.reorderDates(isDayFirst() ? toDayFirst : fromDayFirst)
    await clipboard.paste('C1')
    await tab.glue.commit()
    expect(docInputs(tab)[`${SHEET}!C1`]).toBe('3/4/2026')
  })

  it.each([
    ['mdy', 'dmy', '3/4/2026'],
    ['dmy', 'mdy', '4/3/2026'],
  ] as const)(
    'keeps a date copied from a %s spreadsheet into a %s one',
    async (from, to, saved) => {
      const texts: string[] = []
      vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => texts.push(t) } })
      const clipboardOf = ({ book, isDayFirst }: Awaited<ReturnType<typeof editor>>) =>
        createClipboard({
          cells: {
            read: book.readRect,
            write: book.writeInputs,
            overwrite: book.overwriteInputs,
            formulas: async () => [],
          },
          getCurrentSheet: () => SHEET,
          isDayFirst,
        })
      const source = await editor(from)
      await source.type({ A1: '3/4/2026', B1: '=TEXT(A1,"dd/mm/yyyy")' })
      const read = await source.book.readRect(SHEET, { ...A1, c1: 1 })
      const text = read.displays[0]![1]!
      await clipboardOf(source).copy({ ...A1, c1: 1 })
      const target = await editor(to)
      await clipboardOf(target).pasteFromText(texts[0], 'A1')
      await target.tab.glue.commit()
      vi.unstubAllGlobals()
      expect(docInputs(source.tab)[`${SHEET}!A1`]).toBe(saved)
      expect(docInputs(target.tab)).toEqual({
        [`${SHEET}!A1`]: saved,
        [`${SHEET}!B1`]: to === 'dmy' ? fromDayFirst(text) : text,
      })
    },
  )

  it('keeps a date that undo brings back', async () => {
    const { book, tab, type } = await editor('mdy')
    await type({ A1: '3/4/2026' })
    const undo = createUndo({ doc: tab.doc, glue: tab.glue })
    await type({ A1: 'gone' })
    setDateOrder(tab.doc, 'dmy', tab.glue.localOrigin)
    book.refreshShown()
    await undo.undo()
    expect(docInputs(tab)).toEqual({ [`${SHEET}!A1`]: '3/4/2026' })
    expect(isDocDayFirst(tab.doc)).toBe(true)
  })

  it('keeps a filter on text that only starts like a date', async () => {
    const { book, tab, type, isDayFirst } = await editor('mdy')
    await type({ A1: 'Address', A2: '10.0.0.1', A3: '10.0.0.2' })
    const filter = createSortFilter({ read: book.readRect, write: book.writeInputs }, isDayFirst)
    filter.setRange({ ...A1, r1: 2 }, SHEET)
    filter.setFilter(0, { operator: 'inSet', values: ['10.0.0.1'] }, SHEET)
    setDateOrder(tab.doc, 'dmy', tab.glue.localOrigin)
    await filter.refresh(SHEET)
    expect([...filter.computeHiddenRows(SHEET)]).toEqual([2])
  })

  it('keeps a filter on the dates it was set to', async () => {
    const { book, tab, type, isDayFirst } = await editor('mdy')
    await type({ A1: 'Date', A2: '3/4/2026', A3: '4/3/2026' })
    const filter = createSortFilter({ read: book.readRect, write: book.writeInputs }, isDayFirst)
    filter.setRange({ ...A1, r1: 2 }, SHEET)
    filter.setFilter(0, { operator: 'inSet', values: ['3/4/2026'] }, SHEET)
    await filter.refresh(SHEET)
    expect([...filter.computeHiddenRows(SHEET)]).toEqual([2])
    setDateOrder(tab.doc, 'dmy', tab.glue.localOrigin)
    await filter.refresh(SHEET)
    expect([...filter.computeHiddenRows(SHEET)]).toEqual([2])
  })
})

describe('dates written as text in formulas', () => {
  const april3 = String(dateSerial(2026, 4, 3))

  it.each([
    ['dmy', '3/4/2026', '2/4/2026', '=DATEVALUE("4/3/2026")'],
    ['mdy', '4/3/2026', '4/2/2026', '=DATEVALUE("4/3/2026")'],
  ] as const)('reads them in the order of a %s sheet', async (order, date, before, saved) => {
    const { book, tab, type } = await editor(order)
    await type({ A1: date, A2: '1/1/2026' })
    const formulas = [
      `=DATEVALUE("${date}")`,
      `=COUNTIF(A1:A2,">${before}")`,
      `=COUNTIFS(A1:A2,"<=${date}")`,
      '="3/4/2026"',
      '="Due "&"3/4/2026"',
      '=IF(A1>0,"3/4/2026","")',
      '=CONCATENATE("Due ","3/4/2026")',
    ]
    await type(Object.fromEntries(formulas.map((f, i) => [`B${i + 1}`, f])))
    const read = await book.readRect(SHEET, { r0: 0, c0: 1, r1: 6, c1: 1 })
    expect(read.displays.flat()).toEqual([
      april3,
      '1',
      '2',
      '3/4/2026',
      'Due 3/4/2026',
      '3/4/2026',
      'Due 3/4/2026',
    ])
    expect(read.inputs.flat()).toEqual(formulas)
    expect(docInputs(tab)[`${SHEET}!B1`]).toBe(saved)
  })
})

describe('a date written as text inside a formula', () => {
  const christmas = String(dateSerial(2026, 12, 25))

  it.each([
    ['dmy', '25/12/2026'],
    ['mdy', '12/25/2026'],
  ] as const)('is read in the order of a %s sheet', async (order, date) => {
    const { book, tab, type } = await editor(order)
    const formulas = [
      `=VALUE("${date}")`,
      `=--"${date}"`,
      `=DAY(TRIM("${date}"))`,
      `="${date}"+0`,
      '=VALUE("not a date")',
      `=LEN(TRIM("${date}"))`,
      `="${date}"`,
    ]
    await type(Object.fromEntries(formulas.map((f, i) => [`A${i + 1}`, f])))
    const read = await book.readRect(SHEET, { ...A1, r1: 6 })
    expect(read.displays.flat()).toEqual([
      christmas,
      christmas,
      '25',
      christmas,
      '#VALUE!',
      '10',
      date,
    ])
    expect(read.inputs.flat()).toEqual(formulas)
    expect(docInputs(tab)[`${SHEET}!A1`]).toBe('=VALUE("12/25/2026")')
  })
})

describe('text that reads like a date', () => {
  it.each(['dmy', 'mdy'] as const)(
    'stays text when a %s sheet writes it back as it reads',
    async (order) => {
      const { book, tab, type } = await editor(order)
      await type({ A1: "'Dec/25/2026", B1: '=ISTEXT(A1)' })
      const { inputs } = await book.readRect(SHEET, A1)
      book.writeInputs(SHEET, { A1: inputs[0]![0]! })
      await tab.glue.commit()
      const read = await book.readRect(SHEET, { ...A1, c1: 1 })
      expect(read.displays.flat()).toEqual(['Dec/25/2026', 'TRUE'])
    },
  )
})

describe('a row inserted among short dates', () => {
  it.each([
    ['dmy', ['9/12/2025', '09/12/2025']],
    ['mdy', ['12/9/2025', '12/09/2025']],
  ] as const)('shows a number typed in it as a date in a %s sheet', async (order, shown) => {
    const { book, tab, type, isDayFirst, exported } = await exchanged(order, {})
    await type({ A1: '3/4/2026', B1: '03/04/2026', A2: '5/6/2026', B2: '05/06/2026' })
    const { formats } = tab.stores
    const typed = await insertedLineFormats('row', 0, SHEET, {
      readUsedFormats: book.readUsedFormats,
      numberFormatOf: (id, sn) => formats.get(id, sn).numberFormat,
    })
    book.dispatch(book.command('insertRows', { sheet: SHEET, row: 2, count: 1 }))
    formats.remapRows(insertMap(1, 1), SHEET)
    insertedLineCopy('row', 1, 0, 1, typed, formats)(SHEET)
    await type({ A2: '46000', B2: '46000' })
    const read = await book.readRect(SHEET, { r0: 1, c0: 0, r1: 1, c1: 1 })
    const look = (text: string, c: number) =>
      applyNumberFmt(text, formats.get(cellId(1, c), SHEET).numberFormat, isDayFirst())
    expect(read.displays[0]!.map(look)).toEqual(shown)
    expect((await book.readRect(SHEET, { r0: 2, c0: 0, r1: 2, c1: 0 })).displays).toEqual([
      ['5/6/2026'],
    ])
    const out = await exported()
    const [short, padded] =
      order === 'dmy' ? ['d/m/yyyy', 'dd/mm/yyyy'] : ['m/d/yyyy', 'mm/dd/yyyy']
    expect([out.A2, out.B2]).toMatchObject([
      { t: 'n', v: 46000, z: short },
      { t: 'n', v: 46000, z: padded },
    ])
  })
})

describe('a month name between slashes', () => {
  it.each(['dmy', 'mdy'] as const)('is a date in a %s sheet', async (order) => {
    const { book, type } = await editor(order)
    await type({ A1: '25/Dec/2026', A2: 'Dec/25/2026', B1: '=A1-DATE(2026,12,24)', B2: '=A2-A1' })
    const read = await book.readRect(SHEET, { r0: 0, c0: 1, r1: 1, c1: 1 })
    expect(read.displays.flat()).toEqual(['1', '0'])
  })
})

async function exchanged(order: 'dmy' | 'mdy', cells: Record<string, unknown>) {
  const { utils, write } = await import('xlsx')
  const wb = utils.book_new()
  utils.book_append_sheet(wb, { '!ref': 'A1:C3', ...cells }, SHEET)
  const sheet = await editor(order)
  const { book, tab } = sheet
  let names: string[] = []
  const exchange = useExportImport({
    cells: {
      readSheet: book.readWholeSheet,
      write: (sn: string, map: Record<string, string>, opts?: { imported?: boolean }) =>
        book.writeInputs(sn, map, opts),
      formulas: book.readFormulas,
      addSheet: vi.fn(),
      idle: async () => {
        await tab.glue.commit()
        await tab.client.idle()
      },
    },
    sheetNames: () => names,
    currentSheet: { value: SHEET },
    getCurrentTitle: () => 't',
    getFormats: () => tab.stores.formats,
    getMerge: () => null,
    repopulateGrid: vi.fn(),
    syncNames: vi.fn(),
    switchSheet: vi.fn(),
    syncFlags: vi.fn(),
    isDirty: { value: false },
    isDayFirst: sheet.isDayFirst,
  })
  const buf = write(wb, { type: 'array', bookType: 'xlsx' })
  await exchange.importXLSX({
    target: { files: [{ name: 'book.xlsx', arrayBuffer: async () => buf }], value: '' },
  })
  await tab.glue.commit()
  names = [SHEET]
  const writeBack = async () => {
    const { inputs } = await book.readRect(SHEET, A1)
    book.writeInputs(SHEET, { A1: inputs[0]![0]! })
    await tab.glue.commit()
  }
  const exported = async () => {
    const { read } = await import('xlsx')
    return read(await exchange.buildXLSX(), { type: 'array', cellFormula: true, cellNF: true })
      .Sheets[SHEET]!
  }
  return { ...sheet, writeBack, exported }
}

describe('a date from an Excel file with a month name', () => {
  it.each(['dmy', 'mdy'] as const)('stays a date when a %s sheet writes it back', async (order) => {
    const { book, writeBack } = await exchanged(order, {
      A1: { t: 'n', v: 46381, z: 'mmm/d/yyyy' },
    })
    await writeBack()
    const { inputs, numbers } = await book.readRect(SHEET, A1, { numbers: true })
    expect(inputs).toEqual([['2026-12-25']])
    expect([...numbers!]).toEqual(['A1'])
  })
})

describe('an Excel file in a day-first sheet', () => {
  it('keeps the formulas and dates it brings in, and writes them back the same', async () => {
    const formulas = {
      B1: 'DATEVALUE("3/4/2026")',
      B2: 'COUNTIF(A:A,">12/25/2026")',
      B3: 'DAY("12/25/2026")',
    }
    const { book, tab, writeBack, exported } = await exchanged('dmy', {
      A1: { t: 's', v: 'Dec/25/2026' },
      ...Object.fromEntries(Object.entries(formulas).map(([id, f]) => [id, { t: 'n', v: 0, f }])),
    })
    expect(docInputs(tab)).toMatchObject({
      [`${SHEET}!A1`]: "'Dec/25/2026",
      ...Object.fromEntries(Object.entries(formulas).map(([id, f]) => [`${SHEET}!${id}`, `=${f}`])),
    })
    await writeBack()
    const { numbers } = await book.readRect(SHEET, A1, { numbers: true })
    expect([...numbers!]).toEqual([])
    const out = await exported()
    expect(Object.fromEntries(Object.keys(formulas).map((id) => [id, out[id]?.f]))).toEqual(
      formulas,
    )
    expect(out.A1).toMatchObject({ t: 's', v: 'Dec/25/2026' })
  })
})

describe('text from an Excel file that reads like a date', () => {
  it.each(['dmy', 'mdy'] as const)(
    'stays text, also in the file, when a %s sheet writes it back as it reads',
    async (order) => {
      const { book, type, writeBack, exported } = await exchanged(order, {
        A1: { t: 's', v: 'Dec/25/2026' },
      })
      await writeBack()
      await type({ B1: '=ISTEXT(A1)', C1: "'3/4/2026" })
      const read = await book.readRect(SHEET, { ...A1, c1: 2 })
      expect(read.displays.flat()).toEqual(['Dec/25/2026', 'TRUE', '3/4/2026'])
      const out = await exported()
      expect([out.A1, out.C1]).toMatchObject([
        { t: 's', v: 'Dec/25/2026' },
        { t: 's', v: '3/4/2026' },
      ])
    },
  )
})

describe('text from an Excel file that reads like a date, used in formulas', () => {
  const texts = ['Dec/25/2026', '12/25/2026', '25/12/2026', '2026-12-25', '03/04/2026']
  const imported = (order: 'dmy' | 'mdy') =>
    exchanged(order, {
      '!ref': 'A1:E6',
      ...Object.fromEntries(texts.map((v, r) => [`A${r + 1}`, { t: 's', v }])),
      A6: { t: 'n', v: 46381, z: 'm/d/yyyy' },
    })
  const plusOne = async (order: 'dmy' | 'mdy', text: string) => {
    const { book, type } = await imported(order)
    await type({ E1: `=A${texts.indexOf(text) + 1}+1`, E2: '=A6+1' })
    const read = await book.readRect(SHEET, { r0: 0, c0: 4, r1: 1, c1: 4 }, { numbers: true })
    expect([...read.numbers!]).toContain('E2')
    return read.displays[0]![0]
  }

  it.each([
    ['mdy', texts, ['A6']],
    ['dmy', texts, ['A6']],
  ] as const)(
    'is text to ISTEXT, LEN and &, and stays text in the file, in a %s sheet: %j',
    async (order, stays, numbers) => {
      const { book, type, exported } = await imported(order)
      const rows = stays.map((text) => texts.indexOf(text) + 1)
      await type(
        Object.fromEntries(
          rows.flatMap((r) => [
            [`B${r}`, `=ISTEXT(A${r})`],
            [`C${r}`, `=LEN(A${r})`],
            [`D${r}`, `=A${r}&"x"`],
          ]),
        ),
      )
      const read = await book.readRect(SHEET, { r0: 0, c0: 0, r1: 5, c1: 3 }, { numbers: true })
      expect(rows.map((r) => read.displays[r - 1])).toEqual(
        stays.map((text) => [text, 'TRUE', String(text.length), `${text}x`]),
      )
      expect([...read.numbers!].filter((id) => id.startsWith('A')).sort()).toEqual(numbers)
      const out = await exported()
      expect(rows.map((r) => out[`A${r}`])).toMatchObject(stays.map((v) => ({ t: 's', v })))
      expect(out.A6).toMatchObject({ t: 'n', v: 46381 })
    },
  )

  it.each([
    ['mdy', 'Dec/25/2026', '46382'],
    ['mdy', '12/25/2026', '46382'],
    ['mdy', '25/12/2026', '#VALUE!'],
    ['mdy', '2026-12-25', '46382'],
    ['mdy', '03/04/2026', '46086'],
    ['dmy', '2026-12-25', '46382'],
  ] as const)(
    'adds 1 to it in a %s sheet as Excel does: %s + 1 = %s',
    async (order, text, want) => {
      expect(await plusOne(order, text)).toBe(want)
    },
  )

  it.fails.each([
    ['dmy', 'Dec/25/2026', '#VALUE!'],
    ['dmy', '12/25/2026', '#VALUE!'],
    ['dmy', '25/12/2026', '46382'],
    ['dmy', '03/04/2026', '46116'],
  ] as const)(
    'adds 1 to it in a %s sheet as Excel does: %s + 1 = %s (SHT-96: the engine reads text month first)',
    async (order, text, want) => {
      expect(await plusOne(order, text)).toBe(want)
    },
  )

  it.each(['25/12/2026', '03/04/2026'])(
    'is text to ISTEXT in a dmy sheet as in Excel: %s',
    async (text) => {
      const { book, type } = await imported('dmy')
      const r = texts.indexOf(text) + 1
      await type({ [`B${r}`]: `=ISTEXT(A${r})` })
      const read = await book.readRect(SHEET, { r0: r - 1, c0: 1, r1: r - 1, c1: 1 })
      expect(read.displays[0]).toEqual(['TRUE'])
    },
  )

  it.each(['dmy', 'mdy'] as const)(
    'keeps text with a month name as text in a %s sheet',
    async (order) => {
      const named = ['25 Dec 2026', '25-Dec-2026']
      const { book, type, exported } = await exchanged(order, {
        '!ref': 'A1:B2',
        ...Object.fromEntries(named.map((v, r) => [`A${r + 1}`, { t: 's', v }])),
      })
      await type({ B1: '=ISTEXT(A1)', B2: '=ISTEXT(A2)' })
      const read = await book.readRect(SHEET, { r0: 0, c0: 0, r1: 1, c1: 1 })
      expect(read.displays).toEqual(named.map((text) => [text, 'TRUE']))
      const out = await exported()
      expect([out.A1, out.A2]).toMatchObject(named.map((v) => ({ t: 's', v })))
    },
  )
})

describe('text from an Excel file that reads like a number', () => {
  const texts = [
    '007',
    '00123',
    '50%',
    '$5',
    '1,000',
    '1e3',
    '-0',
    'TRUE',
    '=1+1',
    "'quoted",
    '#N/A',
    '- note',
    '+44 20 7946 0000',
    '₹500',
    '£9.99',
  ]

  it.each(['dmy', 'mdy'] as const)(
    'stays text with the same characters, also in the file, in a %s sheet',
    async (order) => {
      const { book, type, exported } = await exchanged(order, {
        '!ref': 'A1:D17',
        ...Object.fromEntries(texts.map((v, r) => [`A${r + 1}`, { t: 's', v }])),
        A16: { t: 'n', v: 7 },
        A17: { t: 'e', v: 0x2a },
      })
      const rows = texts.map((_, r) => r + 1)
      await type(
        Object.fromEntries(
          rows.flatMap((r) => [
            [`B${r}`, `=ISTEXT(A${r})`],
            [`C${r}`, `=LEN(A${r})`],
          ]),
        ),
      )
      const read = await book.readRect(SHEET, { r0: 0, c0: 0, r1: 16, c1: 2 }, { numbers: true })
      expect(read.displays.slice(0, texts.length)).toEqual(
        texts.map((text) => [text, 'TRUE', String(text.length)]),
      )
      expect([...read.numbers!].filter((id) => id.startsWith('A'))).toEqual(['A16'])
      expect(read.displays.slice(15).map((row) => row[0])).toEqual(['7', '#N/A'])
      const out = await exported()
      expect(rows.map((r) => out[`A${r}`])).toMatchObject(texts.map((v) => ({ t: 's', v })))
      expect(out.A16).toMatchObject({ t: 'n', v: 7 })
    },
  )
})

describe('typed values that read like numbers or dates', () => {
  it.each([
    ['dmy', '03/04/2026', String(dateSerial(2026, 4, 3))],
    ['mdy', '03/04/2026', String(dateSerial(2026, 3, 4))],
  ] as const)('are read as before in a %s sheet: %s', async (order, date, serial) => {
    const { book, type } = await editor(order)
    await type({ A1: '007', A2: '1,000', A3: date, A4: `="${date}"+0` })
    const read = await book.readRect(SHEET, { ...A1, r1: 3 }, { numbers: true })
    expect(read.displays.flat().slice(0, 2)).toEqual(['7', '1,000'])
    expect(read.displays.flat()[3]).toBe(serial)
    expect([...read.numbers!].sort()).toEqual(['A1', 'A2', 'A3', 'A4'])
  })
})
