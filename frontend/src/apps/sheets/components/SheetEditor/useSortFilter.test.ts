import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { createSortFilter } from '../../engine/sortFilter'
import type { Rect } from '../../engine/types'
import { cellId } from '../../utils/cells'
import { useSortFilter } from './useSortFilter.js'

const BUDGET = {
  C5: 'Item',
  D5: 'Cost',
  C6: 'Rent',
  D6: '900',
  C7: 'Food',
  D7: '120',
  C8: 'Total',
  D8: '=SUM(D6:D7)',
} satisfies Record<string, string>

function sheet(selection: Rect, activeCell: string) {
  const cells = { ...BUDGET } satisfies Record<string, string>
  const read = async (_sheet: string, rect: Rect) => {
    const rows: string[][] = []
    for (let r = rect.r0; r <= rect.r1; r++) {
      const row: string[] = []
      for (let c = rect.c0; c <= rect.c1; c++) row.push(cells[cellId(r, c)] ?? '')
      rows.push(row)
    }
    return { inputs: rows, displays: rows }
  }
  const write = (_sheet: string, changed: Record<string, string>) => Object.assign(cells, changed)
  const sortDialog = { open: vi.fn() }
  const pushEditOp = vi.fn()
  const sorting = useSortFilter(
    fromPartial({
      sortFilter: createSortFilter(fromPartial({ read, write })),
      currentSheet: ref('Sheet1'),
      activeCell: ref(activeCell),
      renderVersion: ref(0),
      gridWrapRef: ref(null),
      getGrid: () => ({ getSelection: () => selection }),
      readRect: read,
      rectBlocked: () => false,
      pushEditOp,
      sheetExtent: async () => ({ maxRow: 7, maxCol: 3 }),
      sortDialog: () => sortDialog,
    }),
  )
  return { cells, sorting, sortDialog, pushEditOp }
}

const ONE_CELL = { r0: 0, c0: 0, r1: 0, c1: 0 }

describe('sorting from a menu', () => {
  it('finds the data down a column that does not start at row 1', async () => {
    const { cells, sorting } = sheet(ONE_CELL, 'A1')

    await sorting.sortRange('asc', 3)

    expect(cells).toMatchObject({ C5: 'Item', C6: 'Food', D6: '120', C7: 'Rent', C8: 'Total' })
  })

  it('does nothing from the header of an empty column', async () => {
    const { sorting, pushEditOp } = sheet(ONE_CELL, 'A1')

    await sorting.sortRange('asc', 0)

    expect(pushEditOp).not.toHaveBeenCalled()
  })

  it('opens the dialog with the same range and its guesses', async () => {
    const { sorting, sortDialog } = sheet({ r0: 6, c0: 3, r1: 6, c1: 3 }, 'D7')

    await sorting.openSortDialog()

    expect(sortDialog.open).toHaveBeenCalledWith({
      rect: { r0: 4, c0: 2, r1: 7, c1: 3 },
      col: 3,
      header: true,
      totals: true,
    })
  })

  it('takes the dialog at its word when a guess is unticked', async () => {
    const { cells, sorting } = sheet(ONE_CELL, 'A1')

    await sorting.applySort({
      rect: { r0: 4, c0: 2, r1: 7, c1: 3 },
      col: 2,
      dir: 'asc',
      header: false,
      totals: false,
    })

    expect(cells).toMatchObject({ C5: 'Food', C6: 'Item', C7: 'Rent', C8: 'Total' })
  })
})

function tableSheet(filled: (r: number, c: number) => boolean, maxRow?: number) {
  const reads: Rect[] = []
  const sheetExtent = vi.fn(async () => (maxRow === undefined ? null : { maxRow, maxCol: 100 }))
  const readRect = async (_sheet: string, rect: Rect) => {
    reads.push({ ...rect })
    const rows: string[][] = []
    for (let r = rect.r0; r <= rect.r1; r++) {
      const row: string[] = []
      for (let c = rect.c0; c <= rect.c1; c++) row.push(filled(r, c) ? 'x' : '')
      rows.push(row)
    }
    return { inputs: rows, displays: rows }
  }
  const sorting = useSortFilter(
    fromPartial({
      sortFilter: createSortFilter(fromPartial({ read: readRect, write: () => {} })),
      currentSheet: ref('Sheet1'),
      activeCell: ref('A1'),
      renderVersion: ref(0),
      gridWrapRef: ref(null),
      getGrid: () => null,
      readRect,
      rectBlocked: () => false,
      pushEditOp: vi.fn(),
      sortDialog: () => ({ open: vi.fn() }),
      sheetExtent,
    }),
  )
  return { detect: sorting.detectContiguousBlock, reads, sheetExtent }
}

const box =
  (r0: number, c0: number, r1: number, c1: number) =>
  (r: number, c: number): boolean =>
    r >= r0 && r <= r1 && c >= c0 && c <= c1

describe('finding the table around one cell', () => {
  it('finds a table that touches the top-left corner', async () => {
    const { detect } = tableSheet(box(0, 0, 3, 2))

    expect(await detect(1, 1)).toEqual({ r0: 0, c0: 0, r1: 3, c1: 2 })
  })

  it('finds a table in the middle of the sheet', async () => {
    const { detect, sheetExtent } = tableSheet(box(100, 5, 105, 8), 105)

    expect(await detect(102, 6)).toEqual({ r0: 100, c0: 5, r1: 105, c1: 8 })
    expect(sheetExtent).not.toHaveBeenCalled()
  })

  it('takes in the blank cell just above or left of the table', async () => {
    const { detect } = tableSheet(box(100, 5, 105, 8))

    expect(await detect(99, 6)).toEqual({ r0: 99, c0: 5, r1: 105, c1: 8 })
    expect(await detect(102, 4)).toEqual({ r0: 100, c0: 4, r1: 105, c1: 8 })
    expect(await detect(50, 50)).toBeNull()
  })

  it('widens to ragged rows and stops at blank rows and columns', async () => {
    const table = box(10, 3, 20, 5)
    const { detect } = tableSheet(
      (r, c) =>
        table(r, c) ||
        (r === 12 && c === 2) ||
        (r === 15 && (c === 6 || c === 7)) ||
        (r === 15 && c === 9) ||
        (r === 22 && c === 3),
    )

    expect(await detect(10, 3)).toEqual({ r0: 10, c0: 2, r1: 20, c1: 7 })
  })

  it('finds a single cell, a single column and a single row', async () => {
    expect(await tableSheet(box(50, 50, 50, 50)).detect(50, 50)).toEqual({
      r0: 50,
      c0: 50,
      r1: 50,
      c1: 50,
    })
    expect(await tableSheet(box(0, 4, 499, 4)).detect(250, 4)).toEqual({
      r0: 0,
      c0: 4,
      r1: 499,
      c1: 4,
    })
    expect(await tableSheet(box(7, 0, 7, 39)).detect(7, 20)).toEqual({
      r0: 7,
      c0: 0,
      r1: 7,
      c1: 39,
    })
  })

  it('finds a table longer than the first read', async () => {
    expect(await tableSheet(box(5, 0, 9004, 3)).detect(100, 0)).toEqual({
      r0: 5,
      c0: 0,
      r1: 9004,
      c1: 3,
    })
  })

  it('finds a table over 64,000 rows', async () => {
    expect(await tableSheet(box(0, 0, 69_999, 2)).detect(35_000, 1)).toEqual({
      r0: 0,
      c0: 0,
      r1: 69_999,
      c1: 2,
    })
  })

  it('reads no column past the data on a 10,000 by 10 table', async () => {
    const { detect, reads } = tableSheet(box(0, 0, 9_999, 9))

    expect(await detect(5_000, 4)).toEqual({ r0: 0, c0: 0, r1: 9_999, c1: 9 })
    const cellsRead = reads.reduce((n, r) => n + (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1), 0)
    expect(Math.max(...reads.map((r) => r.c1))).toBeLessThanOrEqual(10)
    expect(cellsRead).toBeLessThanOrEqual(60_000)
  })

  it('reads a column first met on a row far from the anchor in a few reads', async () => {
    const table = box(0, 0, 9_999, 9)
    const { detect, reads } = tableSheet((r, c) => table(r, c) || (r === 7_000 && c === 10))

    expect(await detect(5_000, 4)).toEqual({ r0: 0, c0: 0, r1: 9_999, c1: 10 })
    const touching = (col: number) => reads.filter((r) => r.c0 <= col && r.c1 >= col).length
    expect(touching(10)).toBeLessThanOrEqual(3)
    expect(touching(11)).toBeLessThanOrEqual(3)
  })

  it('finds a 500,000-cell table in a few rounds of reads', async () => {
    const { detect, reads, sheetExtent } = tableSheet(box(0, 0, 49_999, 9), 49_999)

    expect(await detect(25_000, 4)).toEqual({ r0: 0, c0: 0, r1: 49_999, c1: 9 })
    const cellsRead = reads.reduce((n, r) => n + (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1), 0)
    expect(reads.length).toBeLessThanOrEqual(30)
    expect(Math.max(...reads.map((r) => r.r1))).toBeLessThanOrEqual(49_999)
    expect(cellsRead).toBeLessThanOrEqual(600_000)
    expect(sheetExtent).toHaveBeenCalledTimes(1)
  })
})

describe('the filter panel', () => {
  it('reads only its own column of a 10,000-row filter, and lists blanks first', async () => {
    const reads: Rect[] = []
    const shown = (r: number, c: number) =>
      r === 0 ? `H${c}` : c !== 3 || r % 4 === 0 ? '' : ['1,000.00', '$5', 'South'][r % 3]!
    const read = async (_sheet: string, rect: Rect) => {
      reads.push(rect)
      const rows: string[][] = []
      for (let r = rect.r0; r <= rect.r1; r++) {
        const row: string[] = []
        for (let c = rect.c0; c <= rect.c1; c++) row.push(shown(r, c))
        rows.push(row)
      }
      return { inputs: rows, displays: rows }
    }
    const sortFilter = createSortFilter(fromPartial({ read, write: () => {} }))
    sortFilter.setRange({ r0: 0, c0: 0, r1: 10_000, c1: 9 }, 'Sheet1')
    const { filterPanel, openFilterPanel } = useSortFilter(
      fromPartial({
        sortFilter,
        currentSheet: ref('Sheet1'),
        activeCell: ref('A1'),
        renderVersion: ref(0),
        gridWrapRef: ref(null),
        getGrid: () => ({ setFilterRange: vi.fn() }),
        readRect: read,
        rectBlocked: () => false,
        pushEditOp: vi.fn(),
        sheetExtent: async () => ({ maxRow: 10_000, maxCol: 9 }),
        sortDialog: () => ({ open: vi.fn() }),
      }),
    )

    await openFilterPanel(3)

    expect(reads.every((rect) => rect.c0 === 3 && rect.c1 === 3)).toBe(true)
    expect([filterPanel.open, filterPanel.col, filterPanel.allValues]).toEqual([
      true,
      3,
      ['', '$5', '1,000.00', 'South'],
    ])
  })
})

describe('the filter outline', () => {
  it('hands the active filter range to the grid, and null once it is removed', async () => {
    const sortFilter = createSortFilter(
      fromPartial({
        read: async () => ({ inputs: [], displays: [] }),
        write: () => {},
      }),
    )
    const renderVersion = ref(0)
    const setFilterRange = vi.fn()
    useSortFilter(
      fromPartial({
        sortFilter,
        currentSheet: ref('Sheet1'),
        activeCell: ref('A1'),
        renderVersion,
        gridWrapRef: ref(null),
        getGrid: () => ({ setFilterRange }),
        readRect: async () => ({ inputs: [], displays: [] }),
        rectBlocked: () => false,
        pushEditOp: vi.fn(),
        sheetExtent: async () => ({ maxRow: 0, maxCol: 0 }),
        sortDialog: () => ({ open: vi.fn() }),
      }),
    )
    expect(setFilterRange).toHaveBeenLastCalledWith(null)

    const range = { r0: 4, c0: 2, r1: 7, c1: 3 }
    sortFilter.setRange(range, 'Sheet1')
    renderVersion.value++
    await nextTick()
    expect(setFilterRange).toHaveBeenLastCalledWith(range)

    sortFilter.clearRange('Sheet1')
    renderVersion.value++
    await nextTick()
    expect(setFilterRange).toHaveBeenLastCalledWith(null)
  })
})
