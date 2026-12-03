import { describe, expect, it } from 'vitest'

import { createCellPainter } from './painters/cell-painter.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import type { CellFormat } from './types.js'

const LONG = 'a long line of text'

interface PaintOptions {
  values?: Record<string, string>
  styles?: Record<string, CellFormat>
}

function paintLong({ values = { A1: LONG }, styles = {} }: PaintOptions) {
  const ctx = createMockCtx()
  ctx.measureText.mockImplementation(() => ({ width: 180 }))
  let clipX: [number, number] = [-Infinity, Infinity]
  const saved: [number, number][] = []
  let pending: [number, number] | null = null
  ctx.save.mockImplementation(() => saved.push(clipX))
  ctx.restore.mockImplementation(() => (clipX = saved.pop() ?? [-Infinity, Infinity]))
  ctx.rect.mockImplementation((x: number, _y: number, w: number) => (pending = [x, x + w]))
  ctx.clip.mockImplementation(() => {
    if (pending) clipX = [Math.max(clipX[0], pending[0]), Math.min(clipX[1], pending[1])]
  })
  const draws: { x0: number; x1: number }[] = []
  ctx.fillText.mockImplementation((text: string) => {
    if (text === LONG) draws.push({ x0: clipX[0], x1: clipX[1] })
  })
  createCellPainter(ctx, createMockGeo()).drawRegionCells(
    0,
    0,
    0,
    5,
    (id) => values[id] ?? '',
    { getStyle: (id) => styles[id] ?? {} },
    null,
  )
  return {
    left: Math.min(...draws.map((d) => d.x0)),
    right: Math.max(...draws.map((d) => d.x1)),
  }
}

describe('long text beside filled cells', () => {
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

  it('stays inside a cell set to clip', () => {
    const styles = { A1: { textWrap: 'clip' as const }, B1: { backgroundColor: '#ffffff' } }
    expect(paintLong({ styles }).right).toBeLessThanOrEqual(150)
  })
})
