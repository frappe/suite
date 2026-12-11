import { beforeEach, describe, expect, it, vi } from 'vitest'

import { colLabel } from '../utils/cells.js'
import { createClipboard, SystemClipboardError } from './clipboard.js'

function makeSheet(initial = {}) {
  const store = { ...initial }
  const grid = ({ r0, c0, r1, c1 }) => {
    const rows = []
    for (let r = r0; r <= r1; r++) {
      const row = []
      for (let c = c0; c <= c1; c++) row.push(store[colLabel(c) + (r + 1)] ?? '')
      rows.push(row)
    }
    return rows
  }
  return {
    read: async (_sn, rect) => ({ inputs: grid(rect), displays: grid(rect) }),
    write: (_sn, map) => Object.assign(store, map),
    overwrite: async (_sn, map) => Object.assign(store, map),
    formulas: async () => [],
    getCell: (id) => store[id] ?? '',
    _store: () => store,
  }
}

describe('clipboard — copy/paste a pivot', () => {
  let sheet
  const pivotBlob = {
    sourceSheet: 'Src',
    sourceRange: 'A1:B9',
    rows: ['R'],
    cols: [],
    values: [{ field: 'V', agg: 'sum' }],
  }

  beforeEach(() => {
    sheet = makeSheet({ A1: 'H1', A2: 'a', B2: 1 })
  })

  it('captures the pivot blob when the copied range overlaps a pivot', async () => {
    const cb = createClipboard({
      cells: sheet,
      getCurrentSheet: () => 'Sheet1',
      getPivotAt: () => pivotBlob,
    })
    await cb.copy({ r0: 0, c0: 0, r1: 2, c1: 1 })
    expect(cb.getPivotBlob()).toEqual(pivotBlob)
  })

  it('a full paste mints a new pivot at the anchor instead of writing cells', async () => {
    const calls = []
    const cb = createClipboard({
      cells: sheet,
      getCurrentSheet: () => 'Sheet1',
      getPivotAt: () => pivotBlob,
      createPivotFromPaste: (blob, anchorId, sn) => {
        calls.push({ blob, anchorId, sn })
      },
    })
    await cb.copy({ r0: 0, c0: 0, r1: 2, c1: 1 })
    await cb.paste('H1', null, 'all')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ blob: pivotBlob, anchorId: 'H1' })
    expect(sheet.getCell('H1')).toBe('')
  })

  it('paste-special (values) ignores the blob and pastes dead cells', async () => {
    const calls = []
    const cb = createClipboard({
      cells: sheet,
      getCurrentSheet: () => 'Sheet1',
      getPivotAt: () => pivotBlob,
      createPivotFromPaste: (...a) => {
        calls.push(a)
      },
    })
    await cb.copy({ r0: 0, c0: 0, r1: 2, c1: 1 })
    await cb.paste('H1', null, 'values')
    expect(calls).toHaveLength(0)
    expect(sheet.getCell('H1')).toBe('H1')
  })

  it('clears the captured blob on clear()', async () => {
    const cb = createClipboard({
      cells: sheet,
      getCurrentSheet: () => 'Sheet1',
      getPivotAt: () => pivotBlob,
    })
    await cb.copy({ r0: 0, c0: 0, r1: 2, c1: 1 })
    cb.clear()
    expect(cb.getPivotBlob()).toBeNull()
  })
})

describe('clipboard — destination-aware paste', () => {
  let sheet, cb
  beforeEach(() => {
    sheet = makeSheet({ A1: 'X' })
    cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
  })

  it('1×1 source pasted into a multi-cell selection fills every dest cell', async () => {
    await cb.copy({ r0: 0, c0: 0, r1: 0, c1: 0 })
    await cb.paste('B1', null, 'all', { r0: 0, c0: 1, r1: 0, c1: 3 })
    expect(sheet.getCell('B1')).toBe('X')
    expect(sheet.getCell('C1')).toBe('X')
    expect(sheet.getCell('D1')).toBe('X')
  })

  it('1×1 source into a multi-row + multi-col selection tiles fully', async () => {
    await cb.copy({ r0: 0, c0: 0, r1: 0, c1: 0 })
    await cb.paste('B2', null, 'all', { r0: 1, c0: 1, r1: 2, c1: 2 })
    expect(sheet.getCell('B2')).toBe('X')
    expect(sheet.getCell('C2')).toBe('X')
    expect(sheet.getCell('B3')).toBe('X')
    expect(sheet.getCell('C3')).toBe('X')
  })

  it('multi-cell source tiles into a destination that is an integer multiple', async () => {
    sheet = makeSheet({ A1: '1', B1: '2' })
    cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 0, c0: 0, r1: 0, c1: 1 })
    await cb.paste('A2', null, 'all', { r0: 1, c0: 0, r1: 1, c1: 3 })
    expect(sheet.getCell('A2')).toBe('1')
    expect(sheet.getCell('B2')).toBe('2')
    expect(sheet.getCell('C2')).toBe('1')
    expect(sheet.getCell('D2')).toBe('2')
  })

  it('non-tileable destination falls back to anchor paste', async () => {
    sheet = makeSheet({ A1: '1', B1: '2' })
    cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 0, c0: 0, r1: 0, c1: 1 })
    await cb.paste('A2', null, 'all', { r0: 1, c0: 0, r1: 1, c1: 2 })
    expect(sheet.getCell('A2')).toBe('1')
    expect(sheet.getCell('B2')).toBe('2')
    expect(sheet.getCell('C2')).toBe('')
  })

  it('single-cell destination behaves the same as no destSel', async () => {
    await cb.copy({ r0: 0, c0: 0, r1: 0, c1: 0 })
    await cb.paste('B1', null, 'all', { r0: 0, c0: 1, r1: 0, c1: 1 })
    expect(sheet.getCell('B1')).toBe('X')
    expect(sheet.getCell('C1')).toBe('')
  })

  it('pasteFromText tiles a single token across a multi-cell destination', async () => {
    await cb.pasteFromText('hello', 'B1', null, { r0: 0, c0: 1, r1: 0, c1: 3 })
    expect(sheet.getCell('B1')).toBe('hello')
    expect(sheet.getCell('C1')).toBe('hello')
    expect(sheet.getCell('D1')).toBe('hello')
  })

  it('pasteFromText with a single token but single-cell dest writes one cell', async () => {
    await cb.pasteFromText('hi', 'B1', null, { r0: 0, c0: 1, r1: 0, c1: 1 })
    expect(sheet.getCell('B1')).toBe('hi')
    expect(sheet.getCell('C1')).toBe('')
  })
})

describe('clipboard — pasteFromHTML (external table)', () => {
  let sheet, cb
  beforeEach(() => {
    sheet = makeSheet({})
    cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
  })

  it('parses a <table> into rows and columns at the anchor', async () => {
    const html = '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>'
    expect(await cb.pasteFromHTML(html, 'A1', null)).toBe(true)
    expect(sheet.getCell('A1')).toBe('a')
    expect(sheet.getCell('B1')).toBe('b')
    expect(sheet.getCell('A2')).toBe('c')
    expect(sheet.getCell('B2')).toBe('d')
  })

  it('handles th headers and collapses whitespace in cells', async () => {
    const html =
      '<table><tr><th>Name</th><th>MRR</th></tr>' +
      '<tr><td>webdev@lush\n.co.uk</td><td>9,415</td></tr></table>'
    await cb.pasteFromHTML(html, 'A1', null)
    expect(sheet.getCell('A1')).toBe('Name')
    expect(sheet.getCell('B1')).toBe('MRR')
    expect(sheet.getCell('A2')).toBe('webdev@lush .co.uk')
    expect(sheet.getCell('B2')).toBe('9,415')
  })

  it('pads blanks for colspan so columns stay aligned', async () => {
    const html =
      '<table><tr><td colspan="2">June 2026</td><td>x</td></tr>' +
      '<tr><td>1</td><td>2</td><td>3</td></tr></table>'
    await cb.pasteFromHTML(html, 'A1', null)
    expect(sheet.getCell('A1')).toBe('June 2026')
    expect(sheet.getCell('B1')).toBe('')
    expect(sheet.getCell('C1')).toBe('x')
    expect(sheet.getCell('C2')).toBe('3')
  })

  it('returns false when the HTML has no table', async () => {
    expect(await cb.pasteFromHTML('<p>hello world</p>', 'A1', null)).toBe(false)
    expect(sheet.getCell('A1')).toBe('')
  })

  it('ignores rows/cells of a table nested inside a cell (no row bleed)', async () => {
    const html =
      '<table><tr><td>outer</td>' +
      '<td><table><tr><td>inner1</td></tr><tr><td>inner2</td></tr></table></td></tr>' +
      '<tr><td>next</td><td>row</td></tr></table>'
    await cb.pasteFromHTML(html, 'A1', null)
    expect(sheet.getCell('A1')).toBe('outer')
    expect(sheet.getCell('B1')).toBe('inner1inner2')
    expect(sheet.getCell('A2')).toBe('next')
    expect(sheet.getCell('B2')).toBe('row')
    expect(sheet.getCell('A3')).toBe('')
  })
})

describe('clipboard — cut clears the source but not overlapping dest cells', () => {
  it('cut C2:C7 then paste at C3:C8 shifts the column down by one row', async () => {
    const sheet = makeSheet({ C2: '1', C3: '2', C4: '3', C5: '4', C6: '5', C7: '6' })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.cut({ r0: 1, c0: 2, r1: 6, c1: 2 })
    await cb.paste('C3', null, 'all', { r0: 2, c0: 2, r1: 7, c1: 2 })
    expect(sheet.getCell('C2')).toBe('')
    expect(sheet.getCell('C3')).toBe('1')
    expect(sheet.getCell('C4')).toBe('2')
    expect(sheet.getCell('C5')).toBe('3')
    expect(sheet.getCell('C6')).toBe('4')
    expect(sheet.getCell('C7')).toBe('5')
    expect(sheet.getCell('C8')).toBe('6')
  })

  it('cut still fully vacates the source when there is no overlap', async () => {
    const sheet = makeSheet({ A1: '1', A2: '2' })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.cut({ r0: 0, c0: 0, r1: 1, c1: 0 })
    await cb.paste('C1', null, 'all')
    expect(sheet.getCell('A1')).toBe('')
    expect(sheet.getCell('A2')).toBe('')
    expect(sheet.getCell('C1')).toBe('1')
    expect(sheet.getCell('C2')).toBe('2')
  })
})

describe('clipboard — refs pasted off the sheet become #REF! (ISSUES #151)', () => {
  const H2 = { r0: 1, c0: 7, r1: 1, c1: 7 }
  for (const kind of ['all', 'formulas']) {
    it(`copy A6 =SUM(A1:A5) to H2 gives #REF! (${kind})`, async () => {
      const sheet = makeSheet({ A6: '=SUM(A1:A5)' })
      const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
      await cb.copy({ r0: 5, c0: 0, r1: 5, c1: 0 })
      await cb.paste('H2', null, kind, H2)
      expect(sheet.getCell('H2')).toBe('=SUM(#REF!)')
    })
  }

  it('copy I5 =I1*3 to I2 gives =#REF!*3', async () => {
    const sheet = makeSheet({ I5: '=I1*3' })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 4, c0: 8, r1: 4, c1: 8 })
    await cb.paste('I2', null, 'all')
    expect(sheet.getCell('I2')).toBe('=#REF!*3')
  })

  it('copy B1 =A1 to A1 gives =#REF!', async () => {
    const sheet = makeSheet({ B1: '=A1' })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await cb.paste('A1', null, 'all')
    expect(sheet.getCell('A1')).toBe('=#REF!')
  })

  it('in-bounds pastes shift as before', async () => {
    const sheet = makeSheet({ C3: '=A1+$B1+B$2+$A$1+Sheet2!A1+SUM(A1:B2)' })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 2, c0: 2, r1: 2, c1: 2 })
    await cb.paste('F7', null, 'all')
    expect(sheet.getCell('F7')).toBe('=D5+$B5+E$2+$A$1+Sheet2!D5+SUM(D5:E6)')
  })

  it.each([
    ['=A1&"Q1"', '=A2&"Q1"'],
    ['=LOG10(A1)', '=LOG10(A2)'],
    ['=ATAN2(A1,B1)', '=ATAN2(A2,B2)'],
    ["='Q1 Data'!A5", "='Q1 Data'!A6"],
  ])('pasting %s one row down moves only real references (SHT-85)', async (from, to) => {
    const sheet = makeSheet({ C1: from })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 0, c0: 2, r1: 0, c1: 2 })
    await cb.paste('C2', null, 'all')
    expect(sheet.getCell('C2')).toBe(to)
  })

  it('cut-paste near the top edge gives no #REF!', async () => {
    const sheet = makeSheet({ A6: '=SUM(A1:A5)' })
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    await cb.cut({ r0: 5, c0: 0, r1: 5, c1: 0 })
    await cb.paste('H2', null, 'all', H2)
    expect(sheet.getCell('H2')).toBe('=SUM(A1:A5)')
  })
})

describe('clipboard — measure external paste extent (undo-capture bounds)', () => {
  let sheet, cb
  beforeEach(() => {
    sheet = makeSheet({})
    cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
  })

  it('measureTextPaste covers the whole block for a single-cell selection', async () => {
    const text = 'a\tb\tc\n1\t2\t3\n4\t5\t6'
    const rect = cb.measureTextPaste(text, 'A1', { r0: 0, c0: 0, r1: 0, c1: 0 })
    expect(rect).toEqual({ r0: 0, c0: 0, r1: 2, c1: 2 })
  })

  it('measureTextPaste matches the cells the write actually touches', async () => {
    const text = 'a\tb\tc\n1\t2\t3\n4\t5\t6'
    const rect = cb.measureTextPaste(text, 'C3', null)
    await cb.pasteFromText(text, 'C3', null, null)
    expect(rect).toEqual({ r0: 2, c0: 2, r1: 4, c1: 4 })
    expect(sheet.getCell('C3')).toBe('a')
    expect(sheet.getCell('E5')).toBe('6')
  })

  it('measureTextPaste honours a tiled destination (rect === destSel)', async () => {
    const rect = cb.measureTextPaste('x', 'B1', { r0: 0, c0: 1, r1: 0, c1: 3 })
    expect(rect).toEqual({ r0: 0, c0: 1, r1: 0, c1: 3 })
  })

  it('measureTextPaste returns null for empty/blank text', async () => {
    expect(cb.measureTextPaste('', 'A1', null)).toBeNull()
    expect(cb.measureTextPaste('   ', 'A1', null)).toBeNull()
  })

  it('measureHTMLPaste reports the table block; null when there is no table', async () => {
    const html =
      '<table>' +
      '<tr><td>a</td><td>b</td><td>c</td></tr>' +
      '<tr><td>1</td><td>2</td><td>3</td></tr></table>'
    expect(cb.measureHTMLPaste(html, 'A1', { r0: 0, c0: 0, r1: 0, c1: 0 })).toEqual({
      r0: 0,
      c0: 0,
      r1: 1,
      c1: 2,
    })
    expect(cb.measureHTMLPaste('<p>no table</p>', 'A1', null)).toBeNull()
  })
})

describe('clipboard — reading the source', () => {
  it('a paste right after a copy waits for the source read', async () => {
    const sheet = makeSheet({ A1: 'x' })
    let release
    const gate = new Promise((r) => (release = r))
    const read = sheet.read
    sheet.read = async (...a) => {
      await gate
      return read(...a)
    }
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
    void cb.copy({ r0: 0, c0: 0, r1: 0, c1: 0 })
    expect(cb.hasData()).toBe(true)
    const pasted = cb.paste('B1', null, 'all')
    release()
    await pasted
    expect(sheet.getCell('B1')).toBe('x')
  })

  it('a cut pasted on another sheet clears the source sheet', async () => {
    const writes = []
    const cells = {
      read: async () => ({ inputs: [['1']], displays: [['1']] }),
      write: (sn, map) => writes.push([sn, map]),
      formulas: async () => [],
    }
    let sn = 'Sheet1'
    const cb = createClipboard({ cells, getCurrentSheet: () => sn })
    await cb.cut({ r0: 0, c0: 0, r1: 0, c1: 0 })
    sn = 'Sheet2'
    await cb.paste('A1', null, 'all')
    expect(writes).toEqual([
      ['Sheet2', { A1: '1' }],
      ['Sheet1', { A1: '' }],
    ])
  })

  it('a cut pasted over a target picked from the bottom moves its rules with its cells', async () => {
    const sheet = makeSheet({ A1: '1', A2: '2' })
    const condFormat = { addRulesForRange: vi.fn(), moveRules: vi.fn() }
    const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1', condFormat })
    await cb.cut({ r0: 0, c0: 0, r1: 1, c1: 0 })
    await cb.paste('D4', null, 'all', { r0: 0, c0: 3, r1: 3, c1: 3 })
    expect(sheet.getCell('D1')).toBe('1')
    expect(condFormat.moveRules).toHaveBeenCalledWith(expect.objectContaining({ dr: 0, dc: 3 }), {
      r0: 0,
      c0: 3,
      r1: 1,
      c1: 3,
    })
  })

  it('a cut moves the ranges that point at the cells and their whole format rules; a copy does not', async () => {
    const sheet = makeSheet({ A1: '1', A2: '2' })
    const followMove = vi.fn()
    const condFormat = { addRulesForRange: vi.fn(), moveRules: vi.fn() }
    const cb = createClipboard({
      cells: sheet,
      getCurrentSheet: () => 'Sheet1',
      followMove,
      condFormat,
    })
    await cb.copy({ r0: 0, c0: 0, r1: 1, c1: 0 })
    await cb.paste('D1', null, 'all')
    expect(followMove).not.toHaveBeenCalled()
    expect(condFormat.moveRules).not.toHaveBeenCalled()
    await cb.cut({ r0: 0, c0: 0, r1: 1, c1: 0 })
    await cb.paste('D1', null, 'all')
    const move = {
      from: { sheet: 'Sheet1', rect: { r0: 0, c0: 0, r1: 1, c1: 0 } },
      to: 'Sheet1',
      dr: 0,
      dc: 3,
    }
    expect(followMove).toHaveBeenCalledWith(move)
    expect(condFormat.moveRules).toHaveBeenCalledWith(move, { r0: 0, c0: 3, r1: 1, c1: 3 })
    expect(condFormat.addRulesForRange).toHaveBeenCalledTimes(1)
  })

  it('a cut that the server moves still moves the ranges that point at it', async () => {
    const sheet = makeSheet({ A1: '1' })
    const followMove = vi.fn()
    const cells = { ...sheet, move: () => true }
    const cb = createClipboard({ cells, getCurrentSheet: () => 'Sheet1', followMove })
    await cb.cut({ r0: 0, c0: 0, r1: 0, c1: 0 })
    await cb.paste('B2', null, 'all')
    expect(followMove).toHaveBeenCalledWith({
      from: { sheet: 'Sheet1', rect: { r0: 0, c0: 0, r1: 0, c1: 0 } },
      to: 'Sheet1',
      dr: 1,
      dc: 1,
    })
  })

  it('paste values writes what a formula showed when copied', async () => {
    const written = {}
    const cells = {
      read: async () => ({ inputs: [['=1+1']], displays: [['2']] }),
      write: (_sn, map) => Object.assign(written, map),
      overwrite: async (_sn, map) => Object.assign(written, map),
    }
    const cb = createClipboard({ cells, getCurrentSheet: () => 'Sheet1' })
    await cb.copy({ r0: 0, c0: 0, r1: 0, c1: 0 })
    await cb.paste('B1', null, 'values')
    expect(written).toEqual({ B1: '2' })
  })
})

describe('clipboard — carries the format IronCalc gave a typed value', () => {
  function setup(numFmts) {
    const sheet = makeSheet({ A1: '1.5', B1: '0.15', C1: '7' })
    const fmtStore = { C1: { numberFormat: 'number:2' } }
    let asked = null
    const cells = {
      ...sheet,
      read: async (sn, rect, opts) => {
        asked = opts
        return { ...(await sheet.read(sn, rect)), numFmts }
      },
    }
    const formats = {
      get: (id) => fmtStore[id] ?? {},
      set: (id, f) => (fmtStore[id] = f),
      clear: (id) => delete fmtStore[id],
    }
    const cb = createClipboard({ cells, getCurrentSheet: () => 'Sheet1', formats })
    return { cb, fmtStore, sheet, asked: () => asked }
  }

  it('pastes the value with its IronCalc format', async () => {
    const t = setup([['$#,##0.00', '#,##0%', '#,##0']])
    await t.cb.copy({ r0: 0, c0: 0, r1: 0, c1: 2 })
    expect(t.asked()).toEqual({ numFmts: true })
    await t.cb.paste('A3', null, 'all')
    expect(t.sheet.getCell('A3')).toBe('1.5')
    expect(t.fmtStore.A3).toEqual({ numberFormat: 'currency:USD:2' })
    expect(t.fmtStore.B3).toEqual({ numberFormat: 'percentage:0' })
    expect(t.fmtStore.C3).toEqual({ numberFormat: 'number:2' })
  })

  it('adds nothing for general cells', async () => {
    const t = setup([['general', 'general', 'general']])
    await t.cb.copy({ r0: 0, c0: 0, r1: 0, c1: 1 })
    await t.cb.paste('A3', null, 'all')
    expect(t.fmtStore.A3?.numberFormat).toBeUndefined()
  })
})

describe('clipboard — a pasted formula takes the number format of the first cell it uses', () => {
  function setup(fmtStore, typed = new Set(), cells = { A1: '5', A2: '7', B1: '=A1*2' }) {
    const sheet = makeSheet(cells)
    const formats = {
      get: (id) => fmtStore[id] ?? {},
      set: (id, f) => (fmtStore[id] = { ...fmtStore[id], ...f }),
      clear: (id) => delete fmtStore[id],
    }
    return {
      sheet,
      cb: createClipboard({
        cells: sheet,
        getCurrentSheet: () => 'Sheet1',
        formats,
        hasTypedFormat: (id) => typed.has(id),
      }),
    }
  }

  it('when its source has none', async () => {
    const fmtStore = { A2: { numberFormat: 'currency:USD:2' } }
    const { sheet, cb } = setup(fmtStore)
    await cb.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await cb.paste('B2', null, 'all')
    expect(sheet.getCell('B2')).toBe('=A2*2')
    expect(fmtStore.B2).toEqual({ numberFormat: 'currency:USD:2' })
  })

  it('keeps the format it copies from its source, and a values paste takes none', async () => {
    const fmtStore = { A2: { numberFormat: 'currency:USD:2' }, B1: { numberFormat: 'number:1' } }
    const { cb } = setup(fmtStore)
    await cb.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await cb.paste('B2', null, 'all')
    expect(fmtStore.B2).toEqual({ numberFormat: 'number:1' })
    delete fmtStore.B1
    await cb.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await cb.paste('C2', null, 'formulas')
    expect(fmtStore.C2).toBeUndefined()
  })

  it('takes none when the first cell it uses has a typed format', async () => {
    const fmtStore = { B3: { numberFormat: 'currency:USD:2' } }
    const { sheet, cb } = setup(fmtStore, new Set(['A2']), { A1: '5', A2: '7', B1: '=A1+B2' })
    await cb.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await cb.paste('B2', null, 'all')
    expect(sheet.getCell('B2')).toBe('=A2+B3')
    expect(fmtStore.B2?.numberFormat).toBeUndefined()
  })
})

describe('clipboard — a pasted formula reads typed formats it cannot see', () => {
  it('takes none when IronCalc says the first cell it uses has one', async () => {
    const fmtStore = { B3: { numberFormat: 'number:in' } }
    const sheet = makeSheet({ A1: '5', A2: '7', B1: '=A1+B2' })
    const read = []
    const cb = createClipboard({
      cells: sheet,
      getCurrentSheet: () => 'Sheet1',
      formats: {
        get: (id) => fmtStore[id] ?? {},
        set: (id, f) => (fmtStore[id] = { ...fmtStore[id], ...f }),
        clear: (id) => delete fmtStore[id],
      },
      hasTypedFormat: () => undefined,
      readTypedFormats: async (areas) => {
        read.push(...areas)
        return new Set(['Sheet1!A2'])
      },
    })
    await cb.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await cb.paste('B2', null, 'all')
    expect(sheet.getCell('B2')).toBe('=A2+B3')
    expect(read[0]).toEqual({ sheet: 'Sheet1', r0: 1, c0: 0, r1: 1, c1: 0 })
    expect(fmtStore.B2?.numberFormat).toBeUndefined()
  })
})

describe('clipboard — is the system clipboard still ours', () => {
  it('matches the text the copy wrote, and nothing else', async () => {
    const written = []
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t) => written.push(t) } })
    try {
      const sheet = makeSheet({ A1: '=D2*2', B1: 'x', A2: '3' })
      const cb = createClipboard({ cells: sheet, getCurrentSheet: () => 'Sheet1' })
      expect(cb.isStale('anything')).toBe(false)
      await cb.copy({ r0: 0, c0: 0, r1: 1, c1: 1 })
      await Promise.resolve()
      expect(written).toEqual(['=D2*2\tx\n3\t'])
      expect(cb.isStale('=D2*2\tx\n3\t')).toBe(false)
      expect(cb.isStale('=D2*2\tx\r\n3\t\r\n')).toBe(false)
      expect(cb.isStale('copied elsewhere')).toBe(true)
      expect(cb.isStale('')).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Sheets: copying when the system clipboard refuses the text', () => {
  it('fails the copy, so the user can be told pasting elsewhere will not work', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('Document is not focused.')
    })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const cb = createClipboard({ cells: makeSheet({ A1: 'x' }), getCurrentSheet: () => 'Sheet1' })
    const sel = { r0: 0, c0: 0, r1: 0, c1: 0 }
    await expect(cb.copy(sel)).rejects.toThrow(SystemClipboardError)
    await expect(cb.cut(sel)).rejects.toThrow('Document is not focused.')
    expect(cb.hasData()).toBe(true)
    vi.unstubAllGlobals()
  })
})
