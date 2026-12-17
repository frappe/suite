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
