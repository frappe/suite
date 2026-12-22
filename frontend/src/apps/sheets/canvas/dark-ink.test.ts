import { fromPartial } from '@total-typescript/shoehorn'
import { beforeEach, describe, expect, it } from 'vitest'

import { createCellPainter } from './painters/cell-painter.js'
import { inkFor } from './painters/cell-text-style.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import type { CellFormat } from './types.js'

const DARK = {
  '--surface-base': 'oklch(0.205 0 0)',
  '--ink-gray-8': 'oklch(0.885 0 0)',
  '--ink-gray-9': 'oklch(0.979 0 0)',
}
const LIGHT = {
  '--surface-base': 'oklch(1 0 0)',
  '--ink-gray-8': 'oklch(0.205 0 0)',
  '--ink-gray-9': 'oklch(0.168 0 0)',
}

function setTheme(tokens: Record<string, string>) {
  const root = document.documentElement
  root.removeAttribute('style')
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v)
}

function borderColour(fmt: CellFormat) {
  const ctx = createMockCtx()
  const colours: string[] = []
  ctx.stroke.mockImplementation(() => void colours.push(String(ctx.strokeStyle)))
  createCellPainter(fromPartial(ctx), createMockGeo()).drawRegionBorders(0, 0, 0, 0, {
    getStyle: (id) => (id === 'A1' ? fmt : undefined),
  })
  return colours[0]
}

describe('black ink on an unfilled cell in dark mode', () => {
  beforeEach(() => setTheme(DARK))

  it('paints black text in the theme ink, so it stays readable', () => {
    expect(inkFor({ color: '#000000' })).toBe(DARK['--ink-gray-8'])
    expect(inkFor({ color: '#000' })).toBe(DARK['--ink-gray-8'])
  })

  it('treats the picker dark greys like black', () => {
    expect(inkFor({ color: '#1f2937' })).toBe(DARK['--ink-gray-8'])
    expect(inkFor({ color: '#4b5563' })).toBe(DARK['--ink-gray-8'])
  })

  it('keeps a mid grey and any real colour the user chose', () => {
    expect(inkFor({ color: '#6b7280' })).toBe('#6b7280')
    expect(inkFor({ color: '#7f1d1d' })).toBe('#7f1d1d')
    expect(inkFor({ color: '#2563eb' })).toBe('#2563eb')
  })

  it('keeps black text on a filled cell, where it reads against the fill', () => {
    expect(inkFor({ color: '#000000', backgroundColor: '#fef08a' })).toBe('#000000')
  })

  it('paints a black border in the automatic border colour', () => {
    expect(borderColour({ borderTop: { style: 'thin', color: '#000000' } })).toBe(
      DARK['--ink-gray-9'],
    )
  })

  it('keeps a coloured border, and a black one on a filled cell', () => {
    expect(borderColour({ borderTop: { style: 'thin', color: '#dc2626' } })).toBe('#dc2626')
    expect(
      borderColour({ backgroundColor: '#ffffff', borderTop: { style: 'thin', color: '#000000' } }),
    ).toBe('#000000')
  })
})

describe('black ink in light mode', () => {
  beforeEach(() => setTheme(LIGHT))

  it('stays exactly as the user set it', () => {
    expect(inkFor({ color: '#000000' })).toBe('#000000')
    expect(inkFor({ color: '#1f2937' })).toBe('#1f2937')
    expect(borderColour({ borderTop: { style: 'thin', color: '#000000' } })).toBe('#000000')
  })
})
