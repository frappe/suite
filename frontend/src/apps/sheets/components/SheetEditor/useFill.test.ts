import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import { createFormatsEngine, type Format, type FormatsEngine } from '../../engine/formats'
import { cellId } from '../../utils/cells.js'
import { useFill } from './useFill.js'

type Rect = { r0: number; c0: number; r1: number; c1: number }
type RowHeightChange = { before: Record<number, number>; after: Record<number, number> }

function setup(
  inputs: Record<string, string>,
  fmts: Record<string, Format> = {},
  refitRowsFor = vi.fn(() => fromPartial<RowHeightChange | null>(null)),
  engineFmts: Record<string, string> = {},
  dayFirst = false,
  typedFormats: {
    hasTypedFormat?: () => boolean | undefined
    readTypedFormats?: () => Promise<Set<string>>
  } = {},
) {
  const cells = { ...inputs }
  const formatStore = { ...fmts } satisfies Record<string, Format>
  let selection: Rect = { r0: 0, c0: 0, r1: 0, c1: 0 }
  const readRect = (rect: Rect) => {
    const out: Record<string, string> = {}
    for (let r = rect.r0; r <= rect.r1; r++) {
      for (let c = rect.c0; c <= rect.c1; c++) out[cellId(r, c)] = cells[cellId(r, c)] ?? ''
    }
    return out
  }
  const history = { pushOp: vi.fn() }
  const fill = useFill({
    getGrid: () => ({ getSelection: () => selection }),
    currentSheet: { value: 'Sheet1' },
    formats: {
      get: (id: string) => formatStore[id],
      set: (id: string, f: Format) => (formatStore[id] = { ...formatStore[id], ...f }),
      replace: (id: string, f: Format) => {
        if (Object.keys(f).length) formatStore[id] = { ...f }
        else delete formatStore[id]
      },
    },
    merge: { snapshot: () => ({}), getMasterInfo: () => null, merge: vi.fn() },
    validation: { get: () => null, set: vi.fn() },
    condFormat: { extendRulesToRange: vi.fn(), getRules: () => [] },
    history,
    isDirty: { value: false },
    syncFlags: vi.fn(),
    markEdited: vi.fn(),
    readInputs: async (rect: Rect) => readRect(rect),
    writeInputs: (_sn: string, writes: Record<string, string>) => Object.assign(cells, writes),
    captureFormatsRange: (rect: Rect) => {
      const out: Record<string, object | null> = {}
      for (const id of Object.keys(readRect(rect))) out[id] = formatStore[id] ?? null
      return out
    },
    captureValidationRange: () => ({}),
    diffRefs: (a: Record<string, string>, b: Record<string, string>) =>
      [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((id) => a[id] !== b[id]),
    rectBlocked: () => false,
    refitRowsFor,
    dateOrder: () => (dayFirst ? 'dmy' : 'mdy'),
    ...typedFormats,
    readEngineFormats: async (rect: Rect) => {
      const out: Record<string, string> = {}
      for (const id of Object.keys(readRect(rect))) if (engineFmts[id]) out[id] = engineFmts[id]
      return out
    },
  })
  return {
    fill,
    cells,
    formatStore,
    history,
    refitRowsFor,
    select: (rect: Rect) => (selection = rect),
  }
}

describe('Ctrl+D / Ctrl+R', () => {
  it('fill down copies the top row and its formats', async () => {
    const bold = { bold: true, backgroundColor: '#fff2cc' }
    const t = setup({ A1: '100', B1: '=A1*2' }, { A1: bold })
    t.select({ r0: 0, c0: 0, r1: 3, c1: 1 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.cells.A4).toBe('100'))
    expect(t.cells.B4).toBe('=A4*2')
    for (const id of ['A2', 'A3', 'A4']) expect(t.formatStore[id]).toEqual(bold)
    expect(t.formatStore.B2).toBeUndefined()
  })

  it('fill right copies the left column and its formats', async () => {
    const italic = { italic: true }
    const t = setup({ A1: '7' }, { A1: italic })
    t.select({ r0: 0, c0: 0, r1: 0, c1: 2 })
    t.fill.fillRight()
    await vi.waitFor(() => expect(t.cells.C1).toBe('7'))
    expect(t.formatStore.B1).toEqual(italic)
    expect(t.formatStore.C1).toEqual(italic)
  })

  it('copies a number instead of counting up, and clears formats under an unformatted source', async () => {
    const t = setup({ A1: '1', A2: 'x' }, { A2: { bold: true } })
    t.select({ r0: 0, c0: 0, r1: 2, c1: 0 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.cells.A3).toBe('1'))
    expect(t.cells.A2).toBe('1')
    expect(t.formatStore.A2).toBeUndefined()
  })

  it('records one undo step that restores the old formats', async () => {
    const bold = { bold: true }
    const t = setup({ A1: '5' }, { A1: bold })
    t.select({ r0: 0, c0: 0, r1: 1, c1: 0 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.history.pushOp).toHaveBeenCalledTimes(1))
    const op = t.history.pushOp.mock.calls[0]?.[0]
    expect(op.beforeFormats.A2).toBeNull()
    expect(op.afterFormats.A2).toEqual(bold)
  })
})

describe('IronCalc formats', () => {
  it('fill down carries the format IronCalc gave a typed value', async () => {
    const t = setup(
      { A1: '1.5', B1: '0.15', C1: '7' },
      { C1: { numberFormat: 'number:2' } },
      undefined,
      {
        A1: '$#,##0.00',
        B1: '#,##0%',
        C1: '#,##0',
      },
    )
    t.select({ r0: 0, c0: 0, r1: 2, c1: 2 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.cells.A3).toBe('1.5'))
    expect(t.formatStore.A3).toEqual({ numberFormat: 'currency:USD:2' })
    expect(t.formatStore.B2).toEqual({ numberFormat: 'percentage:0' })
    expect(t.formatStore.C2).toEqual({ numberFormat: 'number:2' })
  })
})

describe('a filled formula', () => {
  it('takes the number format of the first cell it uses when its source has none', async () => {
    const currency = { numberFormat: 'currency:USD:2' }
    const t = setup({ A1: '5', A2: '7', B1: '=A1*2' }, { A2: currency })
    t.select({ r0: 0, c0: 1, r1: 1, c1: 1 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.cells.B2).toBe('=A2*2'))
    expect(t.formatStore.B2).toEqual(currency)
    expect(t.history.pushOp.mock.calls[0]?.[0].afterFormats.B2).toEqual(currency)
  })

  it('takes none when IronCalc says the first cell it uses, off screen, has a typed format', async () => {
    const t = setup(
      { A1: '5', A2: '7', B1: '=A1+C2' },
      { C3: { numberFormat: 'number:in' } },
      undefined,
      {},
      false,
      {
        hasTypedFormat: () => undefined,
        readTypedFormats: async () => new Set(['Sheet1!A2']),
      },
    )
    t.select({ r0: 0, c0: 1, r1: 1, c1: 1 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.cells.B2).toBe('=A2+C3'))
    expect(t.formatStore.B2).toBeUndefined()
  })

  it('keeps the format it copies from its source', async () => {
    const t = setup(
      { A1: '5', A2: '7', B1: '=A1*2' },
      { A2: { numberFormat: 'currency:USD:2' }, B1: { numberFormat: 'number:1' } },
    )
    t.select({ r0: 0, c0: 1, r1: 1, c1: 1 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.cells.B2).toBe('=A2*2'))
    expect(t.formatStore.B2).toEqual({ numberFormat: 'number:1' })
  })
})

function setupLooks(inputs: Record<string, string>, prepare: (formats: FormatsEngine) => void) {
  const cells = { ...inputs }
  const formats = createFormatsEngine()
  prepare(formats)
  const readRect = (rect: Rect) => {
    const out: Record<string, string> = {}
    for (let r = rect.r0; r <= rect.r1; r++) {
      for (let c = rect.c0; c <= rect.c1; c++) out[cellId(r, c)] = cells[cellId(r, c)] ?? ''
    }
    return out
  }
  const history = { pushOp: vi.fn() }
  const fill = useFill({
    getGrid: () => ({ getSelection: () => ({ r0: 0, c0: 0, r1: 0, c1: 0 }) }),
    currentSheet: { value: 'Sheet1' },
    formats,
    merge: { snapshot: () => ({}), getMasterInfo: () => null, merge: vi.fn() },
    validation: { get: () => null, set: vi.fn() },
    condFormat: { extendRulesToRange: vi.fn(), getRules: () => [] },
    history,
    isDirty: { value: false },
    syncFlags: vi.fn(),
    markEdited: vi.fn(),
    readInputs: async (rect: Rect) => readRect(rect),
    writeInputs: (_sn: string, writes: Record<string, string>) => Object.assign(cells, writes),
    captureFormatsRange: (rect: Rect) => {
      const out: Record<string, Format | null> = {}
      for (const id of Object.keys(readRect(rect))) {
        const own = formats.getCellFormat(id, 'Sheet1')
        out[id] = Object.keys(own).length ? own : null
      }
      return out
    },
    captureValidationRange: () => ({}),
    diffRefs: (a: Record<string, string>, b: Record<string, string>) =>
      [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((id) => a[id] !== b[id]),
    rectBlocked: () => false,
    refitRowsFor: () => null,
    readEngineFormats: async () => ({}),
  })
  const look = (id: string) => formats.get(id, 'Sheet1')
  return { fill, cells, formats, history, look }
}

describe('fill handle copies the exact look of its source', () => {
  const tbd = { color: '#ff0000', backgroundColor: '#e5e5e5' }
  const fancy = {
    bold: true,
    italic: true,
    underline: true,
    strikethrough: true,
    align: 'center',
    wrap: true,
    borderTop: { style: 'thin', color: '#000000' },
  }

  it('drops the bold of the cells it fills over', async () => {
    const t = setupLooks({ A1: 'TBD', A2: 'A', A3: 'B' }, (f) => {
      f.set('A1', tbd, 'Sheet1')
      f.set('A2', { bold: true, color: '#000000' }, 'Sheet1')
      f.set('A3', { bold: true, color: '#000000' }, 'Sheet1')
    })
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 2, c1: 0 })
    expect([t.cells.A2, t.cells.A3]).toEqual(['TBD', 'TBD'])
    expect(t.formats.getCellFormat('A2', 'Sheet1')).toEqual(tbd)
    expect(t.formats.getCellFormat('A3', 'Sheet1')).toEqual(tbd)
  })

  it('leaves no italic, underline, border, alignment or wrap behind', async () => {
    const t = setupLooks({ A1: 'x', B1: 'y' }, (f) => {
      f.set('A1', tbd, 'Sheet1')
      f.set('B1', fancy, 'Sheet1')
    })
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 0, c1: 1 })
    expect(t.formats.getCellFormat('B1', 'Sheet1')).toEqual(tbd)
  })

  it('leaves the cells plain under a plain source, and still fills the values', async () => {
    const t = setupLooks({ A1: '1', A2: 'old' }, (f) => f.set('A2', fancy, 'Sheet1'))
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 2, c1: 0 })
    expect([t.cells.A2, t.cells.A3]).toEqual(['1', '1'])
    expect(t.formats.getCellFormat('A2', 'Sheet1')).toEqual({})
  })

  it('records each old look in the step, so undo brings it back', async () => {
    const t = setupLooks({ A1: 'TBD', A2: 'A' }, (f) => {
      f.set('A1', tbd, 'Sheet1')
      f.set('A2', { bold: true }, 'Sheet1')
    })
    const takeWrites = t.formats.trackWrites()
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 1, c1: 0 })
    const a2 = takeWrites().find((w) => w.layer === 'cells' && w.key === 'A2')
    expect(a2?.was).toEqual({ bold: true })
    expect(a2?.now).toEqual(tbd)
  })

  it('repeats a two-row pattern upward, row by row', async () => {
    const t = setupLooks({ A5: 'a', A6: 'b' }, (f) => {
      f.set('A5', { bold: true }, 'Sheet1')
      f.set('A6', { italic: true }, 'Sheet1')
      for (const id of ['A1', 'A2', 'A3', 'A4']) f.set(id, { underline: true }, 'Sheet1')
    })
    await t.fill.fillFromHandle({ r0: 4, c0: 0, r1: 5, c1: 0 }, { r0: 0, c0: 0, r1: 5, c1: 0 })
    expect(t.formats.getCellFormat('A1', 'Sheet1')).toEqual({ bold: true })
    expect(t.formats.getCellFormat('A2', 'Sheet1')).toEqual({ italic: true })
    expect(t.formats.getCellFormat('A3', 'Sheet1')).toEqual({ bold: true })
    expect(t.formats.getCellFormat('A4', 'Sheet1')).toEqual({ italic: true })
  })

  it('with Ctrl held, still copies the exact look', async () => {
    const t = setupLooks({ A1: '5', A2: '9' }, (f) => {
      f.set('A1', tbd, 'Sheet1')
      f.set('A2', { bold: true }, 'Sheet1')
    })
    await t.fill.fillFromHandle(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 1, c1: 0 },
      true,
    )
    expect(t.cells.A2).toBe('6')
    expect(t.formats.getCellFormat('A2', 'Sheet1')).toEqual(tbd)
  })

  it('shows no bold from a bold row under a plain source', async () => {
    const t = setupLooks({ A1: 'x' }, (f) => f.setRow(1, { bold: true }, 'Sheet1'))
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 1, c1: 0 })
    expect(t.look('A2').bold).toBeFalsy()
    expect(t.look('B2').bold).toBe(true)
  })
})

describe('wrapped rows', () => {
  it('refit to the filled values, and the height change undoes with the fill', async () => {
    const change = { before: { 1: 24 }, after: { 1: 54 } }
    const t = setup(
      { A1: 'a long line that wraps' },
      {},
      vi.fn(() => change),
    )
    t.select({ r0: 0, c0: 0, r1: 1, c1: 0 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.history.pushOp).toHaveBeenCalledTimes(1))
    expect(t.refitRowsFor).toHaveBeenCalledWith('Sheet1', {
      A1: 'a long line that wraps',
      A2: 'a long line that wraps',
    })
    const op = t.history.pushOp.mock.calls[0]?.[0]
    expect(op.beforeRowH).toEqual(change.before)
    expect(op.afterRowH).toEqual(change.after)
  })

  it('leave the op without heights when no row changes', async () => {
    const t = setup({ A1: '5' })
    t.select({ r0: 0, c0: 0, r1: 1, c1: 0 })
    t.fill.fillDown()
    await vi.waitFor(() => expect(t.history.pushOp).toHaveBeenCalledTimes(1))
    expect(t.history.pushOp.mock.calls[0]?.[0]).not.toHaveProperty('beforeRowH')
  })
})

describe('fill handle with dates', () => {
  it('fills the next day in a month-first sheet', async () => {
    const t = setup({ A1: '3/4/2026' })
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 2, c1: 0 })
    expect([t.cells.A2, t.cells.A3]).toEqual(['3/5/2026', '3/6/2026'])
  })

  it('fills the next day in a day-first sheet', async () => {
    const t = setup({ A1: '3/4/2026' }, {}, undefined, {}, true)
    await t.fill.fillFromHandle({ r0: 0, c0: 0, r1: 0, c1: 0 }, { r0: 0, c0: 0, r1: 2, c1: 0 })
    expect([t.cells.A2, t.cells.A3]).toEqual(['4/4/2026', '5/4/2026'])
  })
})

describe('fill handle with Ctrl held', () => {
  it('copies 5 | 3/4/2026 down, as Excel flips the whole drag to Copy Cells', async () => {
    const t = setup({ A1: '5', B1: '3/4/2026' })
    await t.fill.fillFromHandle(
      { r0: 0, c0: 0, r1: 0, c1: 1 },
      { r0: 0, c0: 0, r1: 2, c1: 1 },
      true,
    )
    expect([t.cells.A2, t.cells.B2, t.cells.A3, t.cells.B3]).toEqual([
      '5',
      '3/4/2026',
      '5',
      '3/4/2026',
    ])
  })

  it('counts a lone 5 down to 6, 7', async () => {
    const t = setup({ A1: '5' })
    await t.fill.fillFromHandle(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      { r0: 0, c0: 0, r1: 2, c1: 0 },
      true,
    )
    expect([t.cells.A2, t.cells.A3]).toEqual(['6', '7'])
  })
})

describe('a date kept as a number with a date format (L-58)', () => {
  const A1 = { r0: 0, c0: 0, r1: 0, c1: 0 }
  const down2 = { r0: 0, c0: 0, r1: 2, c1: 0 }

  it('steps a day on a lone drag when the engine gives it a date format', async () => {
    const t = setup({ A1: '46085' }, {}, undefined, { A1: 'm/d/yyyy' })
    await t.fill.fillFromHandle(A1, down2)
    expect([t.cells.A2, t.cells.A3]).toEqual(['46086', '46087'])
  })

  it('steps a day when the sheet gave it a date format', async () => {
    const t = setup({ A1: '46085' }, { A1: { numberFormat: 'date:dmy' } })
    await t.fill.fillFromHandle(A1, down2)
    expect([t.cells.A2, t.cells.A3]).toEqual(['46086', '46087'])
  })

  it('copies it with Ctrl held, and copies a plain number on a lone drag', async () => {
    const dated = setup({ A1: '46085' }, {}, undefined, { A1: 'dd-mmm-yy' })
    await dated.fill.fillFromHandle(A1, down2, true)
    expect([dated.cells.A2, dated.cells.A3]).toEqual(['46085', '46085'])
    const plain = setup({ A1: '46085' }, { A1: { numberFormat: 'currency:USD:2' } }, undefined, {
      A1: '#,##0',
    })
    await plain.fill.fillFromHandle(A1, down2)
    expect([plain.cells.A2, plain.cells.A3]).toEqual(['46085', '46085'])
  })
})
