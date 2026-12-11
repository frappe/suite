import { beforeEach, describe, expect, it } from 'vitest'

import type { SparkSpec } from '../engine/sparkline.js'
import type { ValidationRule } from '../engine/validation.js'
import { cellKey, parseCellId } from '../utils/cells.js'
import { createCellPainter } from './painters/cell-painter.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import type { CellFormat, CellProvider, CondFormat } from './types.js'

const LONG = 'a long line of text'

function usedKeys(ids: string[]) {
  const keys = ids.map((id) => {
    const at = parseCellId(id)!
    return cellKey(at.row, at.col)
  })
  return () => Float64Array.from(keys.sort((a, b) => a - b))
}
const INK = '#404040'
const INK_IN_DARK_MODE = '#b5b5b5'
const INK_ON_LIGHT = '#101010'
const INK_ON_DARK = '#fafafa'

interface PaintOptions {
  values?: Record<string, string>
  styles?: Record<string, CellFormat>
  cells?: Partial<CellProvider>
  textW?: number
  from?: number
  paneStart?: number
  paneEnd?: number
  texts?: string[]
}

function paintLong({
  values = { A1: LONG },
  styles = {},
  cells = {},
  textW = 180,
  from = 0,
  paneStart,
  paneEnd,
  texts = [LONG],
}: PaintOptions) {
  const ctx = Object.assign(createMockCtx(), { arcTo: () => {} })
  ctx.measureText.mockImplementation(() => ({ width: textW }))
  let clipX: [number, number] = [-Infinity, Infinity]
  const saved: [number, number][] = []
  let pending: [number, number] | null = null
  ctx.save.mockImplementation(() => saved.push(clipX))
  ctx.restore.mockImplementation(() => (clipX = saved.pop() ?? [-Infinity, Infinity]))
  ctx.rect.mockImplementation((x: number, _y: number, w: number) => (pending = [x, x + w]))
  ctx.clip.mockImplementation(() => {
    if (pending) clipX = [Math.max(clipX[0], pending[0]), Math.min(clipX[1], pending[1])]
  })
  const draws: { text: string; ink: string; x0: number; x1: number }[] = []
  ctx.fillText.mockImplementation((text: string) => {
    if (!texts.length || texts.includes(text))
      draws.push({ text, ink: String(ctx.fillStyle), x0: clipX[0], x1: clipX[1] })
  })
  createCellPainter(ctx, createMockGeo()).drawRegionCells(
    0,
    from,
    0,
    from + 5,
    (id) => values[id] ?? '',
    { getStyle: (id) => styles[id] ?? {}, ...cells },
    null,
    null,
    paneStart,
    paneEnd,
  )
  return {
    drawn: draws.length > 0,
    left: Math.min(...draws.map((d) => d.x0)),
    right: Math.max(...draws.map((d) => d.x1)),
    rightOf: (text: string) => Math.max(...draws.flatMap((d) => (d.text === text ? [d.x1] : []))),
    inkAt: (x: number) => draws.flatMap((d) => (d.x0 <= x && x < d.x1 ? [d.ink] : [])),
  }
}

function setInk(ink: string) {
  const root = document.documentElement
  root.removeAttribute('style')
  root.style.setProperty('--ink-gray-8', ink)
  root.style.setProperty('--gray-950', INK_ON_LIGHT)
  root.style.setProperty('--gray-50', INK_ON_DARK)
}

describe('long text beside filled cells', () => {
  beforeEach(() => setInk(INK))

  it.each(['#ffffff', '#fef08a'])('continues over an empty cell filled %s', (backgroundColor) => {
    const { right } = paintLong({ styles: { B1: { backgroundColor } } })
    expect(right).toBeGreaterThanOrEqual(230)
  })

  it('continues leftwards for right-aligned text', () => {
    const { left } = paintLong({
      values: { C1: LONG },
      styles: { C1: { align: 'right' }, B1: { backgroundColor: '#ffffff' } },
    })
    expect(left).toBeLessThanOrEqual(170)
  })

  it('stops at a cell with a value, filled or not', () => {
    const values = { A1: LONG, B1: 'x' }
    expect(paintLong({ values }).right).toBeLessThanOrEqual(150)
    const styles = { B1: { backgroundColor: '#ffffff' } }
    expect(paintLong({ values, styles }).right).toBeLessThanOrEqual(150)
  })

  it('stops at a sparkline and at an empty checkbox', () => {
    const getSparkline = (id: string): SparkSpec | null =>
      id === 'B1' ? { __spark: true, type: 'column', data: [1, 2], color: null } : null
    expect(paintLong({ cells: { getSparkline } }).right).toBeLessThanOrEqual(150)
    const getValidation = (id: string): ValidationRule | null =>
      id === 'B1' ? { type: 'checkbox' } : null
    expect(paintLong({ cells: { getValidation } }).right).toBeLessThanOrEqual(150)
  })

  it('stays inside a cell set to clip', () => {
    const styles = { A1: { textWrap: 'clip' as const }, B1: { backgroundColor: '#ffffff' } }
    expect(paintLong({ styles }).right).toBeLessThanOrEqual(150)
  })

  it('changes colour over each fill it crosses', () => {
    const { inkAt } = paintLong({
      styles: { B1: { backgroundColor: '#262626' }, C1: { backgroundColor: '#fef08a' } },
      textW: 280,
    })
    expect(inkAt(100)).toEqual([INK])
    expect(inkAt(200)).toEqual([INK_ON_DARK])
    expect(inkAt(300)).toEqual([INK_ON_LIGHT])
  })

  it('stays readable over a white fill in dark mode', () => {
    setInk(INK_IN_DARK_MODE)
    const { inkAt } = paintLong({ styles: { B1: { backgroundColor: '#ffffff' } } })
    expect(inkAt(100)).toEqual([INK_IN_DARK_MODE])
    expect(inkAt(200)).toEqual([INK_ON_LIGHT])
  })

  it('stays readable over a conditional fill', () => {
    const getCondFormat = (id: string): CondFormat | null =>
      id === 'B1' ? { backgroundColor: '#262626' } : null
    expect(paintLong({ cells: { getCondFormat } }).inkAt(200)).toEqual([INK_ON_DARK])
  })
})

describe('long text whose own column is scrolled out of view', () => {
  beforeEach(() => setInk(INK))

  it('still runs over the visible empty cells', () => {
    const { right } = paintLong({ textW: 280, from: 1, paneStart: 0 })
    expect(right).toBeGreaterThanOrEqual(340)
  })

  it('is drawn where it was before scrolling', () => {
    const atStart = paintLong({ textW: 280 })
    const scrolled = paintLong({ textW: 280, from: 2, paneStart: 0 })
    expect([scrolled.left, scrolled.right]).toEqual([atStart.left, atStart.right])
  })

  it('stays hidden when a cell with a value is in between', () => {
    const values = { A1: LONG, B1: 'x' }
    expect(paintLong({ values, textW: 280, from: 2, paneStart: 0 }).drawn).toBe(false)
  })

  it('does not reach back past the first column of its pane', () => {
    expect(paintLong({ textW: 280, from: 1, paneStart: 1 }).drawn).toBe(false)
    expect(paintLong({ textW: 280, from: 1 }).drawn).toBe(false)
  })
})

describe('long text that starts far left of the view', () => {
  beforeEach(() => setInk(INK))
  const values = { A1: LONG }
  const getUsedKeys = usedKeys(Object.keys(values))

  it('still shows its tail past the look-back limit', () => {
    const painted = paintLong({
      values,
      cells: { getUsedKeys },
      textW: 2000,
      from: 12,
      paneStart: 0,
    })
    expect(painted.drawn).toBe(true)
    expect(painted.right).toBeGreaterThanOrEqual(2000)
  })

  it('stays hidden when a cell with a value is in between', () => {
    const withX = { A1: LONG, B1: 'x' }
    const cells = { getUsedKeys: usedKeys(Object.keys(withX)) }
    const painted = paintLong({ values: withX, cells, textW: 2000, from: 12, paneStart: 0 })
    expect(painted.drawn).toBe(false)
  })

  it('does not reach back past the first column of its pane', () => {
    const painted = paintLong({
      values,
      cells: { getUsedKeys },
      textW: 2000,
      from: 12,
      paneStart: 1,
    })
    expect(painted.drawn).toBe(false)
  })
})

describe('long text whose own column is right of the view', () => {
  beforeEach(() => setInk(INK))

  it.each(['right', 'center'] as const)(
    'runs %s-aligned text left over the visible empty cells',
    (align) => {
      const painted = paintLong({
        values: { H1: LONG },
        styles: { H1: { align } },
        textW: align === 'right' ? 280 : 500,
        paneEnd: 25,
      })
      expect(painted.drawn).toBe(true)
      expect(painted.left).toBeLessThanOrEqual(600)
    },
  )

  it('runs in from past the look-ahead limit', () => {
    const values = { U1: LONG }
    const painted = paintLong({
      values,
      styles: { U1: { align: 'right' } },
      cells: { getUsedKeys: usedKeys(Object.keys(values)) },
      textW: 2000,
      paneEnd: 25,
    })
    expect(painted.drawn).toBe(true)
    expect(painted.left).toBeLessThanOrEqual(600)
  })

  it('stays hidden when a cell with a value is in between', () => {
    const values = { G1: 'x', H1: LONG }
    const styles = { H1: { align: 'right' as const } }
    expect(paintLong({ values, styles, textW: 280, paneEnd: 25 }).drawn).toBe(false)
  })

  it('does not reach past the last column of its pane', () => {
    const values = { H1: LONG }
    const styles = { H1: { align: 'right' as const } }
    expect(paintLong({ values, styles, textW: 280, paneEnd: 5 }).drawn).toBe(false)
    expect(paintLong({ values, styles, textW: 280 }).drawn).toBe(false)
  })
})

describe('long text on several lines', () => {
  const ONE = 'first line'
  const TWO = 'second line'
  const texts = [ONE, TWO]
  beforeEach(() => setInk(INK))

  it('runs each line over the empty cells beside it', () => {
    const { rightOf } = paintLong({
      values: {
        A1: `${ONE}
${TWO}`,
      },
      texts,
    })
    expect(rightOf(ONE)).toBeGreaterThanOrEqual(230)
    expect(rightOf(TWO)).toBeGreaterThanOrEqual(230)
  })

  it('stops each line at the first cell with a value', () => {
    const values = {
      A1: `${ONE}
${TWO}`,
      C1: 'x',
    }
    const { rightOf } = paintLong({ values, texts, textW: 280 })
    expect(rightOf(ONE)).toBeGreaterThanOrEqual(230)
    expect(rightOf(ONE)).toBeLessThanOrEqual(250)
    expect(rightOf(TWO)).toBeLessThanOrEqual(250)
  })

  it.each(['clip', 'wrap'] as const)('stays inside a cell set to %s', (textWrap) => {
    const values = {
      A1: `${ONE}
${TWO}`,
    }
    const styles = { A1: { textWrap } }
    const painted = paintLong({ values, styles, texts: [] })
    expect(painted.drawn).toBe(true)
    expect(painted.right).toBeLessThanOrEqual(150)
  })
})
