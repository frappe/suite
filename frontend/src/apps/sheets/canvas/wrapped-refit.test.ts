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
    getWrappedIds: vi.fn(() => [...wrapped].filter((id) => values.get(id))),
    readDisplays: vi.fn(
      async (ids: readonly string[]) => new Map(ids.map((id) => [id, values.get(id) ?? ''])),
    ),
  }
  const g = createGrid(canvas, { cells, host: { canEdit: () => true }, lazyValues: true })
  g.resize(800, 600)
  return { g, cells, values }
}

const heights = (g: ReturnType<typeof grid>['g'], rows: number[]) =>
  rows.map((r) => g.getRowHeight(r))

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

describe('refitting rows whose wrapped text changed', () => {
  it('grows the row of a wrapped cell whose shown value got longer', async () => {
    const { g, cells, values } = grid({ A1: '=B9', B3: LONG, B9: 'short' }, new Set(['A1', 'B3']))
    values.set('A1', 'short')
    expect(await g.fitChangedWrapped()).toBe(true)
    expect(heights(g, [0, 2])).toEqual([26, FOUR_LINES])
    cells.readDisplays.mockClear()
    values.set('A1', LONG)
    expect(await g.fitChangedWrapped()).toBe(true)
    expect(heights(g, [0, 2])).toEqual([FOUR_LINES, FOUR_LINES])
    expect(cells.readDisplays.mock.calls[0]?.[0]).toEqual(['A1', 'B3'])
    expect(cells.readDisplays.mock.calls[1]?.[0]).not.toContain('B3')
  })

  it('shrinks the row of a wrapped cell whose shown value got shorter', async () => {
    const { g, values } = grid({ A1: LONG }, new Set(['A1']))
    await g.fitChangedWrapped()
    values.set('A1', 'short')
    expect(await g.fitChangedWrapped()).toBe(true)
    expect(g.getRowHeight(0)).toBe(26)
  })

  it('grows the row of a wrapped cell that starts showing text', async () => {
    const { g, values } = grid({ A1: 'x' }, new Set(['C4']))
    await g.fitChangedWrapped()
    values.set('C4', LONG)
    expect(await g.fitChangedWrapped()).toBe(true)
    expect(g.getRowHeight(3)).toBe(FOUR_LINES)
  })

  it('shrinks the row of a wrapped cell that is no longer a formula', async () => {
    const { g, values } = grid({ C4: LONG }, new Set(['C4']))
    await g.fitChangedWrapped()
    values.delete('C4')
    expect(await g.fitChangedWrapped()).toBe(true)
    expect(g.getRowHeight(3)).toBe(26)
  })

  it('reads only the wrapped cells when nothing they show changed', async () => {
    const { g, cells } = grid({ A1: LONG, B2: 'x', C3: 'y' }, new Set(['A1']))
    await g.fitChangedWrapped()
    cells.readDisplays.mockClear()
    expect(await g.fitChangedWrapped()).toBe(false)
    expect(cells.readDisplays.mock.calls).toEqual([[['A1']]])
  })

  it('does no per-cell work on a sheet without wrapped text', async () => {
    const { g, cells } = grid({ A1: LONG, B2: 'x' }, new Set())
    cells.getCellIds.mockClear()
    cells.getStyle.mockClear()
    expect(await g.fitChangedWrapped()).toBe(false)
    expect(cells.readDisplays).not.toHaveBeenCalled()
    expect(cells.getCellIds).not.toHaveBeenCalled()
    expect(cells.getStyle).not.toHaveBeenCalled()
  })

  it('leaves a row with a hand-set height alone', async () => {
    const { g, values } = grid({ A1: 'short' }, new Set(['A1']))
    g.viewRestore({ rowH: { 0: 40 }, manualRows: [0] })
    await g.fitChangedWrapped()
    values.set('A1', LONG)
    await g.fitChangedWrapped()
    expect(g.getRowHeight(0)).toBe(40)
  })

  it('fits nothing when another sheet opens while the text is read', async () => {
    const { g, cells, values } = grid({ A1: 'short' }, new Set(['A1']))
    await g.fitChangedWrapped()
    values.set('A1', LONG)
    let release = () => {}
    cells.readDisplays.mockImplementationOnce(
      (ids) =>
        new Promise((resolve) => {
          release = () => resolve(new Map(ids.map((id) => [id, values.get(id) ?? ''])))
        }),
    )
    const fitting = g.fitChangedWrapped()
    g.viewRestore({ rowH: {}, manualRows: [] })
    release()
    expect(await fitting).toBe(false)
    expect(g.getRowHeight(0)).toBe(26)
  })
})
