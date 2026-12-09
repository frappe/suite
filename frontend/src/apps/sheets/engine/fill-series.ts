import type { DateOrder } from '../core/date-order.js'
import { cellId } from '../utils/cells.js'
import { adjustFormula } from './formula-adjust.js'
import { dateDetector } from './patterns/date.js'
import { detectSeries } from './patterns/index.js'
import { _asNumbers, _detectStep as numericStep } from './patterns/numeric.js'
import type { Rect } from './types.js'

export type FillMode = 'auto' | 'series' | 'copy'

type Grid = readonly (readonly unknown[])[]
type FillOptions = { mode?: FillMode; order?: DateOrder }

export function computeFillDown(
  srcData: Grid,
  count: number,
  dir = 1,
  { mode = 'auto', order = 'mdy' }: FillOptions = {},
): unknown[][] {
  const first = srcData[0]
  if (!first) throw new Error('Source grid is empty')
  return srcData.length === 1
    ? _fillVerticalFromRow(first, count, dir, mode, order)
    : _fillVerticalFromCols(srcData, count, dir, mode, order)
}

function _stepOrForced(nums: readonly number[], mode: FillMode): number | null {
  const step = numericStep(nums)
  if (step === null && mode === 'series' && nums.length === 1) return 1
  return step
}

function _dateSteps(vals: readonly unknown[], mode: FillMode, order: DateOrder) {
  return vals.map((v) =>
    mode === 'copy' || v == null ? null : dateDetector.detect([String(v)], order),
  )
}

function _fillVerticalFromRow(
  rowVals: readonly unknown[],
  count: number,
  dir: number,
  mode: FillMode = 'auto',
  order: DateOrder = 'mdy',
) {
  const nums = _asNumbers(rowVals)
  const step = nums ? _stepOrForced(nums, mode) : null
  const dates = _dateSteps(rowVals, mode, order)
  const srcCols = rowVals.length
  return Array.from({ length: count }, (_, rOff) =>
    Array.from({ length: srcCols }, (_, ci) =>
      mode !== 'copy' && nums && step !== null
        ? (nums[ci] ?? NaN) + dir * (rOff + 1) * srcCols * step
        : (dates[ci]?.next(rOff + 1, dir) ?? rowVals[ci]),
    ),
  )
}

function _fillVerticalFromCols(
  srcData: Grid,
  count: number,
  dir: number,
  mode: FillMode = 'auto',
  order: DateOrder = 'mdy',
) {
  const srcRows = srcData.length
  const first = srcData[0]
  if (!first) throw new Error('Source grid is empty')
  const srcCols = first.length
  const colSeries = Array.from({ length: srcCols }, (_, ci) => {
    const vals = srcData.map((row) => row[ci])
    const series =
      mode === 'copy'
        ? null
        : detectSeries(
            vals.map((v) => (v == null ? '' : String(v))),
            order,
          )
    return { vals, series }
  })
  return Array.from({ length: count }, (_, rOff) =>
    colSeries.map(({ vals, series }) => {
      if (series) return series.next(rOff + 1, dir)
      const i =
        dir > 0
          ? (srcRows + rOff) % srcRows
          : (((srcRows - 1 - rOff) % srcRows) + srcRows) % srcRows
      return vals[i]
    }),
  )
}

export function computeFillRight(
  srcData: Grid,
  count: number,
  dir = 1,
  { mode = 'auto', order = 'mdy' }: FillOptions = {},
): unknown[][] {
  const first = srcData[0]
  if (!first) throw new Error('Source grid is empty')
  const srcCols = first.length
  return srcCols === 1
    ? _fillHorizontalFromCol(
        srcData.map((r) => r[0]),
        count,
        dir,
        mode,
        order,
      )
    : _fillHorizontalFromRows(srcData, count, dir, mode, order)
}

function _fillHorizontalFromCol(
  colVals: readonly unknown[],
  count: number,
  dir: number,
  mode: FillMode = 'auto',
  order: DateOrder = 'mdy',
) {
  const nums = _asNumbers(colVals)
  const step = nums ? _stepOrForced(nums, mode) : null
  const dates = _dateSteps(colVals, mode, order)
  const srcRows = colVals.length
  return colVals.map((v, ri) =>
    Array.from({ length: count }, (_, cOff) =>
      mode !== 'copy' && nums && step !== null
        ? (nums[ri] ?? NaN) + dir * (cOff + 1) * srcRows * step
        : (dates[ri]?.next(cOff + 1, dir) ?? v),
    ),
  )
}

function _fillHorizontalFromRows(
  srcData: Grid,
  count: number,
  dir: number,
  mode: FillMode = 'auto',
  order: DateOrder = 'mdy',
) {
  const first = srcData[0]
  if (!first) throw new Error('Source grid is empty')
  const srcCols = first.length
  return srcData.map((rowVals) => {
    const series =
      mode === 'copy'
        ? null
        : detectSeries(
            rowVals.map((v) => (v == null ? '' : String(v))),
            order,
          )
    return Array.from({ length: count }, (_, cOff) => {
      if (series) return series.next(cOff + 1, dir)
      const i =
        dir > 0
          ? (srcCols + cOff) % srcCols
          : (((srcCols - 1 - cOff) % srcCols) + srcCols) % srcCols
      return rowVals[i]
    })
  })
}

export function planFill(
  src: Rect,
  total: Rect,
  inputAt: (r: number, c: number) => unknown,
  mode: FillMode = 'auto',
  order: DateOrder = 'mdy',
) {
  const writes: Record<string, string> = {}
  const at = (r: number, c: number) => {
    const id = cellId(r, c)
    return id in writes ? writes[id] : inputAt(r, c)
  }
  const readGrid = (s: Rect) => {
    const data: unknown[][] = []
    for (let r = s.r0; r <= s.r1; r++) {
      const row: unknown[] = []
      for (let c = s.c0; c <= s.c1; c++) row.push(at(r, c))
      data.push(row)
    }
    return data
  }
  const put = (r: number, c: number, val: unknown) => {
    writes[cellId(r, c)] = val == null ? '' : String(val)
  }
  const goDown = total.r1 > src.r1,
    goUp = total.r0 < src.r0
  const goRight = total.c1 > src.c1,
    goLeft = total.c0 < src.c0

  let workSrc = src
  const srcCols = src.c1 - src.c0 + 1
  if (goDown || goUp) {
    const srcRows = src.r1 - src.r0 + 1
    const count = goDown ? total.r1 - src.r1 : src.r0 - total.r0
    const dir = goDown ? 1 : -1
    const filled = computeFillDown(readGrid(src), count, dir, { mode, order })
    filled.forEach((row, rOff) => {
      const r = goDown ? src.r1 + 1 + rOff : src.r0 - 1 - rOff
      row.forEach((val, cOff) => {
        if (typeof val === 'string' && val.startsWith('=')) {
          const srcRowOff =
            dir > 0 ? rOff % srcRows : (((srcRows - 1 - rOff) % srcRows) + srcRows) % srcRows
          val = adjustFormula(val, r - (src.r0 + srcRowOff), 0)
        }
        put(r, src.c0 + cOff, val)
      })
    })
    workSrc = {
      r0: Math.min(src.r0, total.r0),
      r1: Math.max(src.r1, total.r1),
      c0: src.c0,
      c1: src.c1,
    }
  }
  if (goRight || goLeft) {
    const count = goRight ? total.c1 - workSrc.c1 : workSrc.c0 - total.c0
    const dir = goRight ? 1 : -1
    const filled = computeFillRight(readGrid(workSrc), count, dir, { mode, order })
    filled.forEach((row, rOff) =>
      row.forEach((val, cOff) => {
        const c = goRight ? workSrc.c1 + 1 + cOff : workSrc.c0 - 1 - cOff
        if (typeof val === 'string' && val.startsWith('=')) {
          const srcColOff =
            dir > 0 ? cOff % srcCols : (((srcCols - 1 - cOff) % srcCols) + srcCols) % srcCols
          val = adjustFormula(val, 0, c - (workSrc.c0 + srcColOff))
        }
        put(workSrc.r0 + rOff, c, val)
      }),
    )
  }
  return writes
}
