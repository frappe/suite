import { fromPartial } from '@total-typescript/shoehorn'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { chipColor, chipListInk, chipPaletteColor } from './chip-geometry.js'
import { createCellDecorations } from './painters/cell-decorations.js'
import { createCellPainter } from './painters/cell-painter.js'
import { inkFor } from './painters/cell-text-style.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import type { CellFormat, ValidationRule } from './types.js'

const DARK = {
  '--surface-red-2': '#3b1414',
  '--surface-amber-2': '#3b2a0a',
  '--ink-gray-8': '#b5b5b5',
  '--ink-gray-7': '#d0d0d0',
  '--gray-950': '#101010',
  '--gray-50': '#fafafa',
  '--ink-red-5': '#f87171',
  '--ink-gray-5': '#8a8a8a',
  '--ink-base': '#0f0f0f',
  '--ink-cyan-7': '#a5f3fc',
  '--ink-blue-link': '#60a5fa',
}

function setTheme(tokens: Record<string, string>) {
  const root = document.documentElement
  root.removeAttribute('style')
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v)
}

const RULE = fromPartial<ValidationRule>({
  type: 'list',
  options: ['Open', 'Done', 'Mine'],
  colors: { Mine: '#1e3a8a', Pale: '#fde68a' },
})

function paintChip(text: string, rule: ValidationRule = RULE, fmt = {}) {
  const ctx = { ...createMockCtx(), arcTo: vi.fn() }
  const fills: string[] = []
  ctx.fill = () => void fills.push(String(ctx.fillStyle))
  const texts: string[] = []
  ctx.fillText = () => void texts.push(String(ctx.fillStyle))
  const strokes: string[] = []
  ctx.stroke = () => void strokes.push(String(ctx.strokeStyle))
  createCellDecorations(fromPartial(ctx)).drawValidationChip(0, 0, 120, 24, text, fmt, true, rule)
  return { fill: fills[0], ink: texts[0], caret: strokes[0] }
}

describe('dropdown chips follow the theme', () => {
  beforeEach(() => setTheme(DARK))

  it('names frappe-ui tinted surface tokens for the automatic palette', () => {
    expect(chipPaletteColor(0)).toBe('var(--surface-red-2)')
    expect(chipPaletteColor(1)).toBe('var(--surface-amber-2)')
    expect(chipColor('Done', RULE)).toBe('var(--surface-amber-2)')
  })

  it('paints an automatic chip with the dark tint of its token', () => {
    expect(paintChip('Open')).toEqual({ fill: '#3b1414', ink: '#b5b5b5', caret: '#d0d0d0' })
  })

  it('keeps a picked chip colour and picks the text by contrast', () => {
    expect(paintChip('Mine')).toEqual({ fill: '#1e3a8a', ink: '#fafafa', caret: '#fafafa' })
    const pale = { ...RULE, options: ['Pale'] }
    expect(paintChip('Pale', pale)).toEqual({ fill: '#fde68a', ink: '#101010', caret: '#101010' })
  })

  it('keeps a text colour the user set on the cell', () => {
    expect(paintChip('Mine', RULE, { color: '#ff0000' }).ink).toBe('#ff0000')
  })

  it('gives the DOM list the same contrast rule', () => {
    expect(chipListInk('Mine', RULE)).toBe('var(--gray-50)')
    expect(chipListInk('Pale', { ...RULE, options: ['Pale'] })).toBe('var(--gray-950)')
    expect(chipListInk('Open', RULE)).toBeUndefined()
  })
})

describe('canvas marks use theme tokens', () => {
  beforeEach(() => setTheme(DARK))

  function fillsOf(draw: (d: ReturnType<typeof createCellDecorations>) => void) {
    const ctx = { ...createMockCtx(), arcTo: vi.fn() }
    const seen: string[] = []
    ctx.fill = () => void seen.push(`fill ${String(ctx.fillStyle)}`)
    ctx.fillRect = () => void seen.push(`rect ${String(ctx.fillStyle)}`)
    ctx.stroke = () => void seen.push(`stroke ${String(ctx.strokeStyle)}`)
    draw(createCellDecorations(fromPartial(ctx)))
    return seen
  }

  it('note triangle', () => {
    expect(fillsOf((d) => d.drawCommentTriangle(0, 0, 100))).toEqual(['fill #f87171'])
  })

  it('checkbox box and tick', () => {
    expect(fillsOf((d) => d.drawCheckbox(0, 0, 100, 24, false))).toEqual(['stroke #8a8a8a'])
    expect(fillsOf((d) => d.drawCheckbox(0, 0, 100, 24, true))).toEqual([
      'fill #8a8a8a',
      'stroke #0f0f0f',
    ])
  })

  it('diff overlay', () => {
    expect(fillsOf((d) => d.drawDiffOverlay(0, 0, 100, 24))).toEqual(['rect #a5f3fc'])
  })

  it('hyperlink text', () => {
    expect(inkFor({ hyperlink: 'https://frappe.io' })).toBe('#60a5fa')
  })
})

const OKLCH_DARK = {
  '--surface-base': 'oklch(0.205 0 0)',
  '--ink-gray-8': 'oklch(0.885 0 0)',
  '--ink-gray-9': 'oklch(0.979 0 0)',
}
const OKLCH_LIGHT = {
  '--surface-base': 'oklch(1 0 0)',
  '--ink-gray-8': 'oklch(0.205 0 0)',
  '--ink-gray-9': 'oklch(0.168 0 0)',
}

function setOklchTheme(tokens: Record<string, string>) {
  setTheme(tokens)
  document.documentElement.setAttribute('data-theme', tokens === OKLCH_DARK ? 'dark' : 'light')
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
  beforeEach(() => setOklchTheme(OKLCH_DARK))

  it('paints black text in the theme ink, so it stays readable', () => {
    expect(inkFor({ color: '#000000' })).toBe(OKLCH_DARK['--ink-gray-8'])
    expect(inkFor({ color: '#000' })).toBe(OKLCH_DARK['--ink-gray-8'])
  })

  it('treats the picker dark greys like black', () => {
    expect(inkFor({ color: '#1f2937' })).toBe(OKLCH_DARK['--ink-gray-8'])
    expect(inkFor({ color: '#4b5563' })).toBe(OKLCH_DARK['--ink-gray-8'])
  })

  it('keeps a mid grey and any real colour the user chose', () => {
    expect(inkFor({ color: '#6b7280' })).toBe('#6b7280')
    expect(inkFor({ color: '#7f1d1d' })).toBe('#7f1d1d')
    expect(inkFor({ color: '#2563eb' })).toBe('#2563eb')
  })

  it('keeps black text on a filled cell, where it reads against the fill', () => {
    expect(inkFor({ color: '#000000', backgroundColor: '#fef08a' })).toBe('#000000')
  })

  it('paints black text in the theme ink on a dropdown chip, whose fill follows the theme', () => {
    expect(inkFor({ color: '#000000', backgroundColor: 'var(--surface-red-2)' })).toBe(
      OKLCH_DARK['--ink-gray-8'],
    )
  })

  it('paints a black border in the automatic border colour', () => {
    expect(borderColour({ borderTop: { style: 'thin', color: '#000000' } })).toBe(
      OKLCH_DARK['--ink-gray-9'],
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
  beforeEach(() => setOklchTheme(OKLCH_LIGHT))

  it('stays exactly as the user set it', () => {
    expect(inkFor({ color: '#000000' })).toBe('#000000')
    expect(inkFor({ color: '#1f2937' })).toBe('#1f2937')
    expect(borderColour({ borderTop: { style: 'thin', color: '#000000' } })).toBe('#000000')
  })
})

afterAll(() => {
  document.documentElement.removeAttribute('style')
  document.documentElement.setAttribute('data-theme', 'light')
})
