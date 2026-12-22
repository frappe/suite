import { describe, expect, it, vi } from 'vitest'

import { cellKey, parseCellId } from '../utils/cells.js'
import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'
import type { CellValue } from './types.js'

const FOUR_LINES = 4 * 16 + 6
const LONG = 'a\nb\nc\nd'

function keysOf(ids: Iterable<string>): Float64Array {
  const keys = [...ids].map((id) => {
    const p = parseCellId(id)
    return p ? cellKey(p.row, p.col) : -1
  })
  return Float64Array.from(keys.sort((a, b) => a - b))
}

function grid(initial: Record<string, CellValue>, wrapped: Set<string>) {
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const values = new Map(Object.entries(initial))
  const cells = {
    getStyle: vi.fn((id: string) => (wrapped.has(id) ? { textWrap: 'wrap' as const } : {})),
    getDisplay: (id: string) => values.get(id) ?? '',
    getCellIds: vi.fn(() => [...values.keys()]),
    getUsedKeys: vi.fn(() => keysOf(values.keys())),
    readDisplays: vi.fn(
      async (ids: readonly string[]) => new Map(ids.map((id) => [id, values.get(id) ?? ''])),
    ),
  }
  const g = createGrid(canvas, { cells, host: { canEdit: () => true }, lazyValues: true })
  g.resize(800, 600)
  return { g, cells, values }
}

describe('refitting the rows of an edit', () => {
  it('measures only the cells in the edited rows', () => {
    const { g, cells, values } = grid({ A1: 'x', C4: '', D9: 'y' }, new Set(['C4']))
    cells.getCellIds.mockClear()
    values.set('C4', LONG)
    expect(g.refitRowsFor({ C4: LONG })).toEqual({ before: { 3: 26 }, after: { 3: FOUR_LINES } })
    expect(cells.getCellIds).not.toHaveBeenCalled()
  })

  it('keeps the tallest cell of the row when another cell in it is edited', () => {
    const { g, values } = grid({ A4: LONG, C4: '' }, new Set(['A4', 'C4']))
    g.refitRowsFor({ A4: LONG })
    values.set('C4', 'short')
    expect(g.refitRowsFor({ C4: 'short' })).toBeNull()
    expect(g.getRowHeight(3)).toBe(FOUR_LINES)
  })
})

describe('refitting the rows of changed cells', () => {
  it('reads the used cells of each changed row and the changed cells, not every column', async () => {
    const { g, cells } = grid({ A1: 'y', B3: LONG, D3: 'x' }, new Set(['B3']))
    expect(
      await g.fitWrappedRows([
        { row: 2, col: 1 },
        { row: 2, col: 5 },
      ]),
    ).toBe(true)
    expect(g.getRowHeight(2)).toBe(FOUR_LINES)
    expect([...(cells.readDisplays.mock.calls[0]?.[0] ?? [])].sort()).toEqual(['B3', 'D3', 'F3'])
  })
})

describe('auto row heights keep fitting their wrapped cells', () => {
  const TWO_LINES = 2 * 16 + 6
  const SIX_LINES = 6 * 16 + 6

  it('grows and shrinks a height saved by typing when a wrapped formula changes, view untouched', async () => {
    const { g, values } = grid({ A4: 'x', B4: '' }, new Set(['A4', 'B4']))
    values.set('A4', LONG)
    g.refitRowsFor({ A4: LONG })
    const saved = g.viewSnapshot().rowH
    expect(saved[3]).toBe(FOUR_LINES)

    values.set('A4', 'a\nb')
    expect(await g.fitWrappedRows([{ row: 3, col: 0 }])).toBe(true)
    expect(g.getRowHeight(3)).toBe(TWO_LINES)

    values.set('A4', 'a\nb\nc\nd\ne\nf')
    await g.fitWrappedRows([{ row: 3, col: 0 }])
    expect(g.getRowHeight(3)).toBe(SIX_LINES)

    values.set('A4', 'x')
    await g.fitWrappedRows([{ row: 3, col: 0 }])
    expect(g.getRowHeight(3)).toBe(26)
    expect(g.viewSnapshot().rowH).toEqual(saved)
  })

  it('fits saved auto heights when the whole sheet is fitted', async () => {
    const { g, values } = grid({ A4: 'x' }, new Set(['A4']))
    g.viewRestore({ rowH: { 3: FOUR_LINES }, manualRows: [] })
    values.set('A4', 'a\nb')
    await g.fitWrappedRows()
    expect(g.getRowHeight(3)).toBe(TWO_LINES)
  })

  it('keeps a hand-set height', async () => {
    const { g, values } = grid({ A4: 'x' }, new Set(['A4']))
    g.viewRestore({ rowH: { 3: 40 }, manualRows: [3] })
    values.set('A4', LONG)
    expect(await g.fitWrappedRows([{ row: 3, col: 0 }])).toBe(false)
    await g.fitWrappedRows()
    expect(g.getRowHeight(3)).toBe(40)
  })

  it('shows the saved height at once when a row fitted on open is typed taller', async () => {
    const { g, values } = grid({ A4: LONG }, new Set(['A4']))
    await g.fitWrappedRows()
    expect(g.getRowHeight(3)).toBe(FOUR_LINES)

    values.set('A4', 'a\nb\nc\nd\ne\nf')
    g.refitRowsFor({ A4: 'a\nb\nc\nd\ne\nf' })
    expect(g.getRowHeight(3)).toBe(SIX_LINES)
  })

  it('saves the measured height when a fitted auto row is typed in', async () => {
    const { g, values } = grid({ A4: LONG, B4: '' }, new Set(['A4', 'B4']))
    g.refitRowsFor({ A4: LONG })
    values.set('A4', 'a\nb')
    await g.fitWrappedRows([{ row: 3, col: 0 }])
    values.set('B4', 'short')
    expect(g.refitRowsFor({ B4: 'short' })).toEqual({
      before: { 3: FOUR_LINES },
      after: { 3: TWO_LINES },
    })
    expect(g.getRowHeight(3)).toBe(TWO_LINES)
  })
})
