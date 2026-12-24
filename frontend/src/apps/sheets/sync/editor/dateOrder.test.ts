import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { useExportImport } from '../../components/SheetEditor/useExportImport.js'
import { dateSerial, fromDayFirst, toDayFirst } from '../../core/date-order'
import { insertedLineFormats } from '../../engine/typed-formats'
import { cellId } from '../../utils/cells'
import { applyNumberFmt } from '../../utils/format-number'
import type { DateOrder } from '../steps'
import { MAIN, openBook, seen, stored, type Book } from './test-book'
import { openEditor, settle, Sheet } from './test-editors'

const toast = vi.hoisted(() => ({
  info: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => 'busy'),
  success: vi.fn(),
  dismiss: vi.fn(),
}))
vi.mock('frappe-ui', () => ({ toast }))

const A1 = { r0: 0, c0: 0, r1: 0, c1: 0 }

const editor = (order: DateOrder, sheet = new Sheet()) => openBook(sheet, 'ann', order)

const commit = async (book: Book) => {
  await book.sync.commit()
  await settle()
}

describe('on the new sync, a day-first sheet', { timeout: 20_000 }, () => {
  it('reads typed dates day first, and shows and edits them that way, here and after opening again', async () => {
    const sheet = new Sheet()
    const { book, type, column } = await editor('dmy', sheet)
    await type({ A1: '25/12/2026', A2: '25-12-2026', A3: '25 Dec 2026', A4: '3/4/2026' })
    await type({ A5: '2026-12-25', A6: '12/25/2026', A7: '=A4+1', A8: '=MONTH(A4)' })
    await settle()
    const shown = ['25/12/2026', '25-12-2026', '25/12/2026', '3/4/2026']
    const others = ['2026-12-25', '12/25/2026', '4/4/2026', '4']
    expect((await column(8)).shown).toEqual([...shown, ...others])
    expect((await column(6)).inputs).toEqual([...shown, '2026-12-25', '12/25/2026'])
    const { numbers } = await book.readRect(MAIN, { ...A1, r1: 7 }, { numbers: true })
    expect([...numbers]).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A7', 'A8'])
    const reload = await openBook(sheet, 'ben', 'mdy')
    expect(await reload.column(8)).toEqual(await column(8))
  })

  it('shows a typed date day first before the engine answers', async () => {
    const { book } = await editor('dmy')
    book.writeInputs(MAIN, { A1: '25/12/2026' })
    expect(book.displayValue('A1', MAIN)).toBe('25/12/2026')
  })

  it('finds dates as they are shown', async () => {
    const { book, type } = await editor('dmy')
    await type({ A1: '25/12/2026' })
    expect(await book.findCells(MAIN, '25/12')).toEqual([{ row: 1, col: 1, input: '25/12/2026' }])
  })

  it('formats dates as they are shown', async () => {
    const { book, type } = await editor('dmy')
    await type({ A1: '25/12/2026' })
    expect(applyNumberFmt('3/4/2026', 'date:long', true)).toBe('3 Apr 2026')
    expect(applyNumberFmt('3/4/2026', 'date', true)).toBe('03/04/2026')
    const { numFmts } = await book.readRect(MAIN, A1, { numFmts: true })
    expect(numFmts).toEqual([['dd/mm/yyyy']])
  })

  it('sorts by date', async () => {
    const { type, column, sortFilter } = await editor('dmy')
    await type({ A1: '5/1/2027', A2: '25/12/2026', A3: '3/4/2026' })
    await settle()
    await sortFilter().sortRows({ ...A1, r1: 2 }, 0, 'asc', MAIN)
    await settle()
    expect((await column(3)).shown).toEqual(['3/4/2026', '25/12/2026', '5/1/2027'])
  })
})

describe('on the new sync, changing the date order', { timeout: 20_000 }, () => {
  const typed = { A1: '3/4/2026', A2: '12/25/2026', A3: '25/12/2026', A4: "'3/4/2026" }

  async function changed() {
    const sheet = new Sheet()
    const ann = await editor('mdy', sheet)
    const ben = await openEditor(sheet, 'ben', 'mdy')
    await ann.type(typed)
    await ann.type({ B1: '=MONTH(A1)' })
    await settle()
    const before = await stored(ann.editor)
    ann.setDayFirst(true)
    await settle()
    return { ...ann, sheet, ben, before }
  }

  it('keeps every date, and shows it in the new order, here and in another editor', async () => {
    const { sheet, ben, column, before } = await changed()
    expect((await column(4)).shown).toEqual(['4/3/2026', '25/12/2026', '25/12/2026', '3/4/2026'])
    expect(await stored(ben)).toEqual(before)
    expect((await seen(ben)).B1).toBe('3')
    const later = await openEditor(sheet, 'cas', 'mdy')
    expect([ben.sync.isDayFirst, later.sync.isDayFirst]).toEqual([true, true])
    expect(await stored(later)).toEqual(before)
  })

  it('keeps every date when the cells are written back as they read', async () => {
    const { book, editor: ann, column, before } = await changed()
    const { inputs } = await column(4)
    book.writeInputs(MAIN, Object.fromEntries(inputs.map((v, i) => [`A${i + 1}`, v])))
    await ann.sync.commit()
    await settle()
    expect(await stored(ann)).toEqual(before)
  })

  it('keeps a date copied before the change and pasted after it', async () => {
    const ann = await editor('mdy')
    await ann.type({ A1: '3/4/2026' })
    await settle()
    const clipboard = ann.clipboard()
    await clipboard.copy(A1)
    ann.setDayFirst(true)
    clipboard.reorderDates(toDayFirst)
    await clipboard.paste('C1')
    await commit(ann)
    expect((await stored(ann.editor)).C1).toBe('3/4/2026')
  })

  it.each([
    ['mdy', 'dmy', '3/4/2026'],
    ['dmy', 'mdy', '4/3/2026'],
  ] as const)(
    'keeps a date copied from a %s spreadsheet into a %s one',
    async (from, to, saved) => {
      const texts: string[] = []
      const kept = new Map<string, string>()
      vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => texts.push(t) } })
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => kept.set(key, value),
      })
      try {
        const source = await editor(from)
        await source.type({ A1: '3/4/2026', B1: '=TEXT(A1,"dd/mm/yyyy")' })
        await settle()
        const read = await source.book.readRect(MAIN, { ...A1, c1: 1 })
        const text = read.displays[0]?.[1] ?? ''
        await source.clipboard().copy({ ...A1, c1: 1 })
        const target = await editor(to)
        await target.clipboard().pasteFromText(texts[0], 'A1')
        await commit(target)
        expect((await stored(source.editor)).A1).toBe(saved)
        expect(await stored(target.editor)).toEqual({
          A1: saved,
          B1: to === 'dmy' ? fromDayFirst(text) : text,
        })
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it('keeps a date that undo brings back, as the date order is not an undo step', async () => {
    const ann = await editor('mdy')
    await ann.type({ A1: '3/4/2026' })
    await settle()
    await ann.type({ A1: 'gone' })
    await settle()
    ann.setDayFirst(true)
    await settle()
    await ann.sync.undo()
    await settle()
    expect(await stored(ann.editor)).toEqual({ A1: '3/4/2026' })
    expect(ann.sync.isDayFirst).toBe(true)
  })

  it('does not make the date order a step to undo', async () => {
    const ann = await editor('mdy')
    await ann.type({ A1: '3/4/2026' })
    await settle()
    await ann.sync.undo()
    await settle()
    ann.setDayFirst(true)
    await settle()
    expect((await ann.sync.undo()).done).toBe(false)
    expect(ann.sync.isDayFirst).toBe(true)
  })

  it('keeps a filter on text that only starts like a date', async () => {
    const ann = await editor('mdy')
    await ann.type({ A1: 'Address', A2: '10.0.0.1', A3: '10.0.0.2' })
    await settle()
    const filter = ann.sortFilter()
    filter.setRange({ ...A1, r1: 2 }, MAIN)
    filter.setFilter(0, { operator: 'inSet', values: ['10.0.0.1'] }, MAIN)
    ann.setDayFirst(true)
    await filter.refresh(MAIN)
    expect([...filter.computeHiddenRows(MAIN)]).toEqual([2])
  })

  it('keeps a filter on the dates it was set to', async () => {
    const ann = await editor('mdy')
    await ann.type({ A1: 'Date', A2: '3/4/2026', A3: '4/3/2026' })
    await settle()
    const filter = ann.sortFilter()
    filter.setRange({ ...A1, r1: 2 }, MAIN)
    filter.setFilter(0, { operator: 'inSet', values: ['3/4/2026'] }, MAIN)
    await filter.refresh(MAIN)
    expect([...filter.computeHiddenRows(MAIN)]).toEqual([2])
    ann.setDayFirst(true)
    await filter.refresh(MAIN)
    expect([...filter.computeHiddenRows(MAIN)]).toEqual([2])
  })
})

describe('on the new sync, dates written as text in formulas', { timeout: 20_000 }, () => {
  const april3 = String(dateSerial(2026, 4, 3))

  it.each([
    ['dmy', '3/4/2026', '2/4/2026', '=DATEVALUE("4/3/2026")'],
    ['mdy', '4/3/2026', '4/2/2026', '=DATEVALUE("4/3/2026")'],
  ] as const)('reads them in the order of a %s sheet', async (order, date, before, saved) => {
    const ann = await editor(order)
    await ann.type({ A1: date, A2: '1/1/2026' })
    const formulas = [
      `=DATEVALUE("${date}")`,
      `=COUNTIF(A1:A2,">${before}")`,
      `=COUNTIFS(A1:A2,"<=${date}")`,
      '="3/4/2026"',
      '="Due "&"3/4/2026"',
      '=IF(A1>0,"3/4/2026","")',
      '=CONCATENATE("Due ","3/4/2026")',
    ]
    await ann.type(Object.fromEntries(formulas.map((f, i) => [`B${i + 1}`, f])))
    await settle()
    const read = await ann.book.readRect(MAIN, { r0: 0, c0: 1, r1: 6, c1: 1 })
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
    expect((await stored(ann.editor)).B1).toBe(saved)
  })
})

describe('on the new sync, a date written as text inside a formula', { timeout: 20_000 }, () => {
  const christmas = String(dateSerial(2026, 12, 25))

  it.each([
    ['dmy', '25/12/2026'],
    ['mdy', '12/25/2026'],
  ] as const)('is read in the order of a %s sheet', async (order, date) => {
    const ann = await editor(order)
    const formulas = [
      `=VALUE("${date}")`,
      `=--"${date}"`,
      `=DAY(TRIM("${date}"))`,
      `="${date}"+0`,
      '=VALUE("not a date")',
      `=LEN(TRIM("${date}"))`,
      `="${date}"`,
    ]
    await ann.type(Object.fromEntries(formulas.map((f, i) => [`A${i + 1}`, f])))
    await settle()
    const read = await ann.book.readRect(MAIN, { ...A1, r1: 6 })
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
    expect((await stored(ann.editor)).A1).toBe('=VALUE("12/25/2026")')
  })
})

describe('on the new sync, text that reads like a date', { timeout: 20_000 }, () => {
  it.each(['dmy', 'mdy'] as const)(
    'stays text when a %s sheet writes it back as it reads',
    async (order) => {
      const ann = await editor(order)
      await ann.type({ A1: "'Dec/25/2026", B1: '=ISTEXT(A1)' })
      await settle()
      const { inputs } = await ann.book.readRect(MAIN, A1)
      ann.book.writeInputs(MAIN, { A1: inputs[0]?.[0] ?? '' })
      await commit(ann)
      const read = await ann.book.readRect(MAIN, { ...A1, c1: 1 })
      expect(read.displays.flat()).toEqual(['Dec/25/2026', 'TRUE'])
    },
  )
})

describe('on the new sync, a month name between slashes', { timeout: 20_000 }, () => {
  it.each(['dmy', 'mdy'] as const)('is a date in a %s sheet', async (order) => {
    const ann = await editor(order)
    await ann.type({
      A1: '25/Dec/2026',
      A2: 'Dec/25/2026',
      B1: '=A1-DATE(2026,12,24)',
      B2: '=A2-A1',
    })
    await settle()
    const read = await ann.book.readRect(MAIN, { r0: 0, c0: 1, r1: 1, c1: 1 })
    expect(read.displays.flat()).toEqual(['1', '0'])
  })
})

describe(
  'on the new sync, typed values that read like numbers or dates',
  { timeout: 20_000 },
  () => {
    it.each([
      ['dmy', '03/04/2026', String(dateSerial(2026, 4, 3))],
      ['mdy', '03/04/2026', String(dateSerial(2026, 3, 4))],
    ] as const)('are read as before in a %s sheet: %s', async (order, date, serial) => {
      const ann = await editor(order)
      await ann.type({ A1: '007', A2: '1,000', A3: date, A4: `="${date}"+0` })
      await settle()
      const read = await ann.book.readRect(MAIN, { ...A1, r1: 3 }, { numbers: true })
      expect(read.displays.flat().slice(0, 2)).toEqual(['7', '1,000'])
      expect(read.displays.flat()[3]).toBe(serial)
      expect([...read.numbers].sort((a: string, b: string) => a.localeCompare(b))).toEqual([
        'A1',
        'A2',
        'A3',
        'A4',
      ])
    })
  },
)

async function exchanged(order: DateOrder, cells: Record<string, unknown>) {
  const { utils, write } = await import('xlsx')
  const wb = utils.book_new()
  utils.book_append_sheet(wb, { '!ref': 'A1:C3', ...cells }, MAIN)
  const ann = await editor(order)
  const { book, stores, sync, client } = ann
  const exchange = useExportImport({
    cells: {
      readSheet: book.readWholeSheet,
      write: (sn: string, map: Record<string, string>, opts?: { imported?: boolean }) =>
        book.writeInputs(sn, map, opts),
      formulas: book.readFormulas,
      addSheet: vi.fn(),
      extent: book.sheetExtent,
      usedCells: book.usedCells,
      read: book.readRect,
      idle: async () => {
        await sync.commit()
        await client.idle()
      },
    },
    sheetNames: () => [MAIN],
    currentSheet: ref(MAIN),
    getCurrentTitle: () => 't',
    getFormats: () => stores.formats,
    getMerge: () => null,
    repopulateGrid: vi.fn(),
    syncNames: vi.fn(),
    switchSheet: vi.fn(),
    syncFlags: vi.fn(),
    isDirty: ref(false),
    isDayFirst: ann.isDayFirst,
    askLocation: async () => 'replaceTab',
    holdSaves: async (run: () => Promise<unknown>) => {
      const out = await run()
      await sync.commit()
      return out
    },
  })
  const buf = write(wb, { type: 'array', bookType: 'xlsx' })
  await exchange.importXLSX({
    target: { files: [{ name: 'book.xlsx', arrayBuffer: async () => buf }], value: '' },
  })
  await commit(ann)
  const writeBack = async () => {
    const { inputs } = await book.readRect(MAIN, A1)
    book.writeInputs(MAIN, { A1: inputs[0]?.[0] ?? '' })
    await commit(ann)
  }
  const exported = async () => {
    const { read } = await import('xlsx')
    const file = read(await exchange.buildXLSX(), {
      type: 'array',
      cellFormula: true,
      cellNF: true,
    })
    return file.Sheets[MAIN] ?? {}
  }
  return { ...ann, writeBack, exported }
}

describe('on the new sync, a row inserted among short dates', { timeout: 20_000 }, () => {
  it.each([
    ['dmy', ['9/12/2025', '09/12/2025']],
    ['mdy', ['12/9/2025', '12/09/2025']],
  ] as const)('shows a number typed in it as a date in a %s sheet', async (order, shown) => {
    const { book, type, sync, stores, isDayFirst, exported } = await exchanged(order, {})
    await type({ A1: '3/4/2026', B1: '03/04/2026', A2: '5/6/2026', B2: '05/06/2026' })
    await settle()
    const { formats } = stores
    const typed = await insertedLineFormats('row', 0, MAIN, {
      readUsedFormats: book.readUsedFormats,
      numberFormatOf: (id, sn) => formats.get(id, sn).numberFormat,
    })
    const row = { type: 'insertRows' as const, sheet: MAIN, at: 1, count: 1, like: 0 }
    expect(await sync.server?.arrange({ ...row, numberFormats: typed })).toBe(true)
    await settle()
    await type({ A2: '46000', B2: '46000' })
    await settle()
    const read = await book.readRect(MAIN, { r0: 1, c0: 0, r1: 1, c1: 1 })
    const look = (text: string, c: number) =>
      applyNumberFmt(text, formats.get(cellId(1, c), MAIN).numberFormat, isDayFirst())
    expect(read.displays[0]?.map(look)).toEqual(shown)
    expect((await book.readRect(MAIN, { r0: 2, c0: 0, r1: 2, c1: 0 })).displays).toEqual([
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

describe(
  'on the new sync, a date from an Excel file with a month name',
  { timeout: 20_000 },
  () => {
    it.each(['dmy', 'mdy'] as const)(
      'stays a date when a %s sheet writes it back',
      async (order) => {
        const { book, writeBack } = await exchanged(order, {
          A1: { t: 'n', v: 46381, z: 'mmm/d/yyyy' },
        })
        await writeBack()
        const { inputs, numbers } = await book.readRect(MAIN, A1, { numbers: true })
        expect(inputs).toEqual([['2026-12-25']])
        expect([...numbers]).toEqual(['A1'])
      },
    )
  },
)

describe('on the new sync, an Excel file in a day-first sheet', { timeout: 20_000 }, () => {
  it('keeps the formulas and dates it brings in, and writes them back the same', async () => {
    const formulas = {
      B1: 'DATEVALUE("3/4/2026")',
      B2: 'COUNTIF(A:A,">12/25/2026")',
      B3: 'DAY("12/25/2026")',
    }
    const {
      book,
      editor: ann,
      writeBack,
      exported,
    } = await exchanged('dmy', {
      A1: { t: 's', v: 'Dec/25/2026' },
      ...Object.fromEntries(Object.entries(formulas).map(([id, f]) => [id, { t: 'n', v: 0, f }])),
    })
    expect(await stored(ann)).toMatchObject({
      A1: "'Dec/25/2026",
      ...Object.fromEntries(Object.entries(formulas).map(([id, f]) => [id, `=${f}`])),
    })
    await writeBack()
    const { numbers } = await book.readRect(MAIN, A1, { numbers: true })
    expect([...numbers]).toEqual([])
    const out = await exported()
    expect(Object.fromEntries(Object.keys(formulas).map((id) => [id, out[id]?.f]))).toEqual(
      formulas,
    )
    expect(out.A1).toMatchObject({ t: 's', v: 'Dec/25/2026' })
  })
})

describe(
  'on the new sync, text from an Excel file that reads like a date',
  { timeout: 20_000 },
  () => {
    it.each(['dmy', 'mdy'] as const)(
      'stays text, also in the file, when a %s sheet writes it back as it reads',
      async (order) => {
        const { book, type, writeBack, exported } = await exchanged(order, {
          A1: { t: 's', v: 'Dec/25/2026' },
        })
        await writeBack()
        await type({ B1: '=ISTEXT(A1)', C1: "'3/4/2026" })
        await settle()
        const read = await book.readRect(MAIN, { ...A1, c1: 2 })
        expect(read.displays.flat()).toEqual(['Dec/25/2026', 'TRUE', '3/4/2026'])
        const out = await exported()
        expect([out.A1, out.C1]).toMatchObject([
          { t: 's', v: 'Dec/25/2026' },
          { t: 's', v: '3/4/2026' },
        ])
      },
    )
  },
)

describe(
  'on the new sync, text from an Excel file that reads like a date, used in formulas',
  {
    timeout: 20_000,
  },
  () => {
    const texts = ['Dec/25/2026', '12/25/2026', '25/12/2026', '2026-12-25', '03/04/2026']
    const imported = (order: DateOrder) =>
      exchanged(order, {
        '!ref': 'A1:E6',
        ...Object.fromEntries(texts.map((v, r) => [`A${r + 1}`, { t: 's', v }])),
        A6: { t: 'n', v: 46381, z: 'm/d/yyyy' },
      })
    const plusOne = async (order: DateOrder, text: string) => {
      const { book, type } = await imported(order)
      await type({ E1: `=A${texts.indexOf(text) + 1}+1`, E2: '=A6+1' })
      await settle()
      const read = await book.readRect(MAIN, { r0: 0, c0: 4, r1: 1, c1: 4 }, { numbers: true })
      expect([...read.numbers]).toContain('E2')
      return read.displays[0]?.[0]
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
        await settle()
        const read = await book.readRect(MAIN, { r0: 0, c0: 0, r1: 5, c1: 3 }, { numbers: true })
        expect(rows.map((r) => read.displays[r - 1])).toEqual(
          stays.map((text) => [text, 'TRUE', String(text.length), `${text}x`]),
        )
        expect(
          [...read.numbers]
            .filter((id: string) => id.startsWith('A'))
            .sort((a: string, b: string) => a.localeCompare(b)),
        ).toEqual(numbers)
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
        await settle()
        const read = await book.readRect(MAIN, { r0: r - 1, c0: 1, r1: r - 1, c1: 1 })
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
        await settle()
        const read = await book.readRect(MAIN, { r0: 0, c0: 0, r1: 1, c1: 1 })
        expect(read.displays).toEqual(named.map((text) => [text, 'TRUE']))
        const out = await exported()
        expect([out.A1, out.A2]).toMatchObject(named.map((v) => ({ t: 's', v })))
      },
    )
  },
)

describe(
  'on the new sync, text from an Excel file that reads like a number',
  {
    timeout: 20_000,
  },
  () => {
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
        await settle()
        const read = await book.readRect(MAIN, { r0: 0, c0: 0, r1: 16, c1: 2 }, { numbers: true })
        expect(read.displays.slice(0, texts.length)).toEqual(
          texts.map((text) => [text, 'TRUE', String(text.length)]),
        )
        expect([...read.numbers].filter((id: string) => id.startsWith('A'))).toEqual(['A16'])
        expect(read.displays.slice(15).map((row: string[]) => row[0])).toEqual(['7', '#N/A'])
        const out = await exported()
        expect(rows.map((r) => out[`A${r}`])).toMatchObject(texts.map((v) => ({ t: 's', v })))
        expect(out.A16).toMatchObject({ t: 'n', v: 7 })
      },
    )
  },
)
