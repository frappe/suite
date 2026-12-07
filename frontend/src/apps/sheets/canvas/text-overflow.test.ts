import { beforeEach, describe, expect, it } from 'vitest'

import type { SparkSpec } from '../engine/sparkline.js'
import type { ValidationRule } from '../engine/validation.js'
import { createCellPainter } from './painters/cell-painter.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import type { CellFormat, CellProvider, CondFormat } from './types.js'

const LONG = 'a long line of text'
const INK = '#404040'
const INK_IN_DARK_MODE = '#b5b5b5'
const INK_ON_LIGHT = '#101010'
const INK_ON_DARK = '#fafafa'

interface PaintOptions {
  values?: Record<string, string>
  styles?: Record<string, CellFormat>
  cells?: Partial<CellProvider>
  textW?: number
}

function paintLong({ values = { A1: LONG }, styles = {}, cells = {}, textW = 180 }: PaintOptions) {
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
  const draws: { ink: string; x0: number; x1: number }[] = []
  ctx.fillText.mockImplementation((text: string) => {
    if (text === LONG) draws.push({ ink: String(ctx.fillStyle), x0: clipX[0], x1: clipX[1] })
  })
  createCellPainter(ctx, createMockGeo()).drawRegionCells(
    0,
    0,
    0,
    5,
    (id) => values[id] ?? '',
    { getStyle: (id) => styles[id] ?? {}, ...cells },
    null,
  )
  return {
    left: Math.min(...draws.map((d) => d.x0)),
    right: Math.max(...draws.map((d) => d.x1)),
    inkAt: (x: number) => draws.flatMap((d) => (d.x0 <= x && x < d.x1 ? [d.ink] : [])),
  }
}

function setInk(ink: string) {
  const root = document.documentElement
  root.removeAttribute('style')
  root.style.setProperty('--ink-gray-7', ink)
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
