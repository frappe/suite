import { cssVariables } from 'frappe-ui/tailwind/tokens'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  COL_HEADER_H,
  COLORS,
  FRAME_W,
  HEADER_ACCENT_W,
  OUTLINE_W,
  ROW_HEADER_W,
} from './constants.js'
import { createHeaderPainter } from './painters/header-painter.js'
import { contrast, createMockCtx, createMockGeo, TrackingCanvas } from './painters/test-utils.js'

function rowHeaders() {
  const ctx = createMockCtx()
  const tint: Record<string, string> = {}
  const ink: Record<string, string> = {}
  const font: Record<string, string> = {}
  const spacing: Record<string, string> = {}
  ctx.fillRect = (_x: number, y: number, w: number) => {
    if (w <= HEADER_ACCENT_W) return
    tint[Math.round((y - COL_HEADER_H) / 24) + 1] = String(ctx.fillStyle)
  }
  ctx.fillText = (text: string) => {
    ink[text] = String(ctx.fillStyle)
    font[text] = ctx.font
    spacing[text] = ctx.letterSpacing
  }
  const hp = createHeaderPainter(ctx, createMockGeo())
  const range = { r0: 1, c0: 1, r1: 2, c1: 1 }
  hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, 'cell')
  return { tint, ink, font, spacing }
}

describe('selection headers', () => {
  it('marks every header the range covers the same way', () => {
    const { tint, ink, font } = rowHeaders()
    for (const row of ['2', '3']) {
      expect(tint[row], `row ${row}`).toBe(COLORS.activeHeader)
      expect(ink[row], `row ${row}`).toBe(COLORS.activeHeaderText)
      expect(font[row], `row ${row}`).toMatch(/^600 12px /)
    }
  })

  it('leaves rows outside the selection plain', () => {
    const { ink, font } = rowHeaders()
    for (const row of ['1', '4']) {
      expect(ink[row], `row ${row}`).toBe(COLORS.headerText)
      expect(font[row], `row ${row}`).toMatch(/^500 12px /)
    }
  })

  it('tracks every label 0.02em, as Suite text does', () => {
    vi.stubGlobal('CanvasRenderingContext2D', TrackingCanvas)
    const { spacing } = rowHeaders()
    vi.unstubAllGlobals()
    for (const row of ['1', '2', '3', '4']) expect(spacing[row], `row ${row}`).toBe('0.24px')
  })
})

function separators() {
  const ctx = createMockCtx()
  const rows: Record<string, string> = {}
  const cols: Record<string, string> = {}
  let last = ''
  ctx.fillText = (text: string) => void (last = text)
  ctx.stroke = () => {
    if (!last) return
    if (/^\d+$/.test(last)) rows[last] = String(ctx.strokeStyle)
    else cols[last] = String(ctx.strokeStyle)
    last = ''
  }
  const hp = createHeaderPainter(ctx, createMockGeo())
  const range = { r0: 1, c0: 1, r1: 2, c1: 2 }
  hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, 'cell')
  hp.drawColHeaders(0, 3, 0, 50, 600, range, 'cell')
  return { rows, cols }
}

const style = document.documentElement.style
function applyTheme(theme: 'light' | 'dark'): void {
  const vars =
    theme === 'light' ? cssVariables.light : { ...cssVariables.light, ...cssVariables.dark }
  for (const [name, value] of Object.entries(vars)) style.setProperty(name, String(value))
}

describe('the grid\u2019s quiet colours', () => {
  afterEach(() => {
    style.cssText = ''
  })

  it.each(['light', 'dark'] as const)('read the design tokens in %s mode', (theme) => {
    applyTheme(theme)
    const token = (name: string) => style.getPropertyValue(name).trim()
    expect(COLORS.headerBg).toBe(token('--surface-base'))
    expect(COLORS.gridLine).toBe(token('--outline-gray-2'))
    expect(COLORS.headerText).toBe(token('--ink-gray-7'))
    expect(COLORS.activeHeaderText).toBe(token('--ink-gray-9'))
    expect(COLORS.cellText).toBe(token('--ink-gray-8'))
    expect(COLORS.activeHeader).toBe(token('--surface-gray-2'))
    expect(COLORS.fullHeader).toBe(token('--ink-gray-9'))
    expect(COLORS.fullHeaderText).toBe(token('--ink-base'))
  })

  it.each(['light', 'dark'] as const)('keep gridlines off the background in %s mode', (theme) => {
    applyTheme(theme)
    expect(COLORS.gridLine).not.toBe(COLORS.white)
  })
})

describe('separators between selected headers', () => {
  afterEach(() => {
    style.cssText = ''
  })

  it.each(['light', 'dark'] as const)('stay visible on the tint in %s mode', (theme) => {
    applyTheme(theme)
    const { rows, cols } = separators()
    for (const line of [rows['2'], cols['B']]) {
      expect(line).toBe(COLORS.activeHeaderLine)
      expect(line).not.toBe(COLORS.activeHeader)
    }
  })

  it('match on both outer edges of the selection', () => {
    const { rows, cols } = separators()
    expect(rows['1']).toBe(COLORS.gridLine)
    expect(rows['3']).toBe(COLORS.gridLine)
    expect(cols['A']).toBe(COLORS.gridLine)
    expect(cols['C']).toBe(COLORS.gridLine)
  })

  it('stay the plain gridline colour outside the selection', () => {
    const { rows, cols } = separators()
    for (const row of ['1', '4']) expect(rows[row], `row ${row}`).toBe(COLORS.gridLine)
    for (const col of ['A', 'D']) expect(cols[col], `col ${col}`).toBe(COLORS.gridLine)
  })
})

describe('selected header tint', () => {
  function tints() {
    const ctx = createMockCtx()
    const rects: [number, number, number, number][] = []
    ctx.fillRect = (...r: [number, number, number, number]) => {
      if (ctx.fillStyle === COLORS.activeHeader) rects.push(r)
    }
    const hp = createHeaderPainter(ctx, createMockGeo())
    const range = { r0: 1, c0: 1, r1: 2, c1: 2 }
    hp.drawColHeaders(0, 3, 0, 50, 600, range, 'cell')
    hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, 'cell')
    return rects
  }

  it('leaves the separator on its left edge uncovered', () => {
    const [b, c, row2, row3] = tints()
    expect([b[0], b[2]]).toEqual([151, 99])
    expect([c[0], c[2]]).toEqual([251, 99])
    expect([row2[1], row2[3]]).toEqual([49, 23])
    expect([row3[1], row3[3]]).toEqual([73, 23])
  })
})

function lightness(colour: string): number {
  const m = /oklch\(([\d.]+)/.exec(colour)
  if (!m) throw new Error(`not an oklch colour: ${colour}`)
  return Number(m[1])
}

const gap = (a: string, b: string) => Math.abs(lightness(a) - lightness(b))

function edges() {
  const ctx = createMockCtx()
  const lines: { x: number; y: number; style: string }[] = []
  let at = { x: 0, y: 0 }
  ctx.moveTo = (x: number, y: number) => void (at = { x, y })
  ctx.stroke = () => void lines.push({ ...at, style: String(ctx.strokeStyle) })
  const hp = createHeaderPainter(ctx, createMockGeo())
  const range = { r0: 0, c0: 0, r1: 0, c1: 0 }
  hp.drawColHeaders(0, 3, 0, 50, 600, range, 'cell')
  hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, 'cell')
  hp.drawCorner()
  return {
    bottom: lines.find((l) => l.x === ROW_HEADER_W && l.y === COL_HEADER_H + 0.5)?.style,
    right: lines.find((l) => l.x === ROW_HEADER_W + 0.5 && l.y === COL_HEADER_H)?.style,
  }
}

describe('the header frame', () => {
  afterEach(() => {
    style.cssText = ''
  })

  it.each(['light', 'dark'] as const)('shares the cells\u2019 background in %s mode', (theme) => {
    applyTheme(theme)
    expect(COLORS.headerBg).toBe(COLORS.white)
  })

  it.each(['light', 'dark'] as const)('ends at a plain grid line in %s mode', (theme) => {
    applyTheme(theme)
    const { bottom, right } = edges()
    for (const line of [bottom, right]) expect(line).toBe(COLORS.gridLine)
  })
})

describe('selected header fill', () => {
  afterEach(() => {
    style.cssText = ''
  })

  function fills(mode: 'cell' | 'row' | 'col') {
    const ctx = createMockCtx()
    const rows: Record<string, string> = {}
    const cols: Record<string, string> = {}
    const lines: Record<string, string> = {}
    const ink: Record<string, string> = {}
    let fill = ''
    let last = ''
    ctx.fillRect = () => {
      if (ctx.fillStyle !== COLORS.headerBg) fill = String(ctx.fillStyle)
    }
    ctx.fillText = (text: string) => {
      if (/^\d+$/.test(text)) rows[text] = fill
      else cols[text] = fill
      ink[text] = String(ctx.fillStyle)
      fill = ''
      last = text
    }
    ctx.stroke = () => {
      if (last) lines[last] = String(ctx.strokeStyle)
      last = ''
    }
    const hp = createHeaderPainter(ctx, createMockGeo())
    const range =
      mode === 'col' ? { r0: 0, c0: 1, r1: 999, c1: 2 } : { r0: 1, c0: 0, r1: 2, c1: 25 }
    hp.drawColHeaders(0, 3, 0, 50, 600, range, mode)
    hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, mode)
    return { rows, cols, lines, ink }
  }

  it.each(['light', 'dark'] as const)('is clear against the header in %s mode', (theme) => {
    applyTheme(theme)
    expect(gap(COLORS.activeHeader, COLORS.headerBg)).toBeGreaterThanOrEqual(0.03)
  })

  it.each(['light', 'dark'] as const)('is full on wholly selected rows in %s mode', (theme) => {
    applyTheme(theme)
    const { rows, cols, lines } = fills('row')
    expect(rows['2']).toBe(COLORS.fullHeader)
    expect(rows['3']).toBe(COLORS.fullHeader)
    expect(rows['1']).toBe('')
    expect(cols['A']).toBe(COLORS.activeHeader)
    expect(gap(COLORS.fullHeader, COLORS.headerBg)).toBeGreaterThan(
      gap(COLORS.activeHeader, COLORS.headerBg) + 0.01,
    )
    expect(lines['2']).toBe(COLORS.fullHeaderLine)
    expect(gap(COLORS.fullHeaderLine, COLORS.fullHeader)).toBeGreaterThanOrEqual(0.08)
  })

  it.each(['light', 'dark'] as const)(
    'divides whole headers with a quiet line from the same ink scale in %s mode',
    (theme) => {
      applyTheme(theme)
      const ratio = contrast(COLORS.fullHeaderLine, COLORS.fullHeader)
      expect(ratio).toBeGreaterThanOrEqual(1.4)
      expect(ratio).toBeLessThanOrEqual(2.5)
      expect(ratio).toBeLessThan(contrast(COLORS.fullHeaderText, COLORS.fullHeader))
    },
  )

  it.each(['light', 'dark'] as const)('is full on wholly selected columns in %s mode', (theme) => {
    applyTheme(theme)
    const { rows, cols } = fills('col')
    expect(cols['B']).toBe(COLORS.fullHeader)
    expect(cols['C']).toBe(COLORS.fullHeader)
    expect(cols['A']).toBe('')
    expect(rows['1']).toBe(COLORS.activeHeader)
  })

  it('stays the lighter tint for a cell range', () => {
    const { rows, cols, ink } = fills('cell')
    expect(rows['2']).toBe(COLORS.activeHeader)
    expect(cols['A']).toBe(COLORS.activeHeader)
    expect(ink['2']).toBe(COLORS.activeHeaderText)
  })

  it.each(['light', 'dark'] as const)(
    'is near-black ink with a base label on whole rows and columns in %s mode',
    (theme) => {
      applyTheme(theme)
      const token = (name: string) => style.getPropertyValue(name).trim()
      for (const mode of ['row', 'col'] as const) {
        const { rows, cols, ink } = fills(mode)
        const label = mode === 'row' ? '2' : 'B'
        const other = mode === 'row' ? 'A' : '1'
        expect(mode === 'row' ? rows[label] : cols[label], mode).toBe(token('--ink-gray-9'))
        expect(ink[label], mode).toBe(token('--ink-base'))
        expect(ink[other], mode).toBe(COLORS.activeHeaderText)
      }
      expect(gap(COLORS.fullHeaderText, COLORS.fullHeader)).toBeGreaterThanOrEqual(0.6)
    },
  )

  it.each(['light', 'dark'] as const)(
    'is full on every header for select-all in %s mode',
    (theme) => {
      applyTheme(theme)
      const ctx = createMockCtx()
      const ink: Record<string, string> = {}
      const fill: Record<string, string> = {}
      let last = ''
      ctx.fillRect = () => void (last = String(ctx.fillStyle))
      ctx.fillText = (text: string) => {
        ink[text] = String(ctx.fillStyle)
        fill[text] = last
      }
      const hp = createHeaderPainter(ctx, createMockGeo())
      const range = { r0: 0, c0: 0, r1: 999, c1: 25 }
      hp.drawColHeaders(0, 3, 0, 50, 600, range, 'all')
      hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, 'all')
      for (const label of ['A', 'C', '1', '3']) {
        expect(fill[label], label).toBe(COLORS.fullHeader)
        expect(ink[label], label).toBe(COLORS.fullHeaderText)
      }
    },
  )
})

describe('accent line on the selected headers', () => {
  afterEach(() => {
    style.cssText = ''
  })

  function accents(mode: 'cell' | 'row' | 'col' | 'all', range = { r0: 1, c0: 1, r1: 2, c1: 2 }) {
    const ctx = createMockCtx()
    const rects: [number, number, number, number][] = []
    ctx.fillRect = (...r: [number, number, number, number]) => {
      if (ctx.fillStyle === COLORS.selBorder && Math.min(r[2], r[3]) <= 3) rects.push(r)
    }
    const hp = createHeaderPainter(ctx, createMockGeo())
    hp.drawColHeaders(0, 3, 0, 50, 600, range, mode)
    hp.drawRowHeaders(0, 3, 0, COL_HEADER_H, 600, range, mode)
    return rects
  }

  it.each(['light', 'dark'] as const)('is the selection ink in %s mode', (theme) => {
    applyTheme(theme)
    expect(COLORS.selBorder).toBe(style.getPropertyValue('--ink-gray-9').trim())
    expect(accents('cell').length).toBeGreaterThan(0)
  })

  it('is as thin as the range outline, not the active-cell frame', () => {
    expect(HEADER_ACCENT_W).toBe(OUTLINE_W)
    expect(OUTLINE_W).toBe(1)
    expect(OUTLINE_W).toBeLessThan(FRAME_W)
  })

  it('runs along the inner edge of only the selected headers', () => {
    const w = OUTLINE_W
    expect(accents('cell')).toEqual([
      [150, COL_HEADER_H - w, 101, w],
      [250, COL_HEADER_H - w, 101, w],
      [ROW_HEADER_W - w, 48, w, 25],
      [ROW_HEADER_W - w, 72, w, 25],
    ])
  })

  it('stays unbroken across a frozen column, over the separators', () => {
    const ctx = createMockCtx()
    const last: { x: number; kind: string }[] = []
    let at = 0
    ctx.moveTo = (x: number) => void (at = x)
    ctx.stroke = () => void last.push({ x: Math.floor(at), kind: 'separator' })
    ctx.fillRect = (x: number, _y: number, w: number, h: number) => {
      if (ctx.fillStyle !== COLORS.selBorder || h > 3) return
      for (let px = x; px < x + w; px++) last.push({ x: px, kind: 'accent' })
    }
    const hp = createHeaderPainter(ctx, createMockGeo())
    hp.drawColHeaders(1, 3, 1, 150, 600, { r0: 0, c0: 0, r1: 0, c1: 1 }, 'cell')
    for (const px of [149, 150, 151, 250]) {
      const final = last.filter((e) => e.x === px).at(-1)
      expect(final?.kind, `pixel ${px}`).toBe('accent')
    }
  })

  it('follows the selection as it grows', () => {
    const grown = accents('cell', { r0: 1, c0: 1, r1: 3, c1: 3 })
    expect(grown).toHaveLength(6)
  })

  it.each(['col', 'row', 'all'] as const)('is left off when a whole %s is selected', (mode) => {
    expect(accents(mode)).toEqual([])
  })
})
