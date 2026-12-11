import { afterEach, describe, expect, it, vi } from 'vitest'

import { lineHeightFor } from '../utils/text-wrap.js'
import { applyCellFont, chipFont } from './chip-geometry.js'
import { DEFAULT_FONT_SIZE } from './constants.js'
import { createMockCtx, TrackingCanvas } from './painters/test-utils.js'

describe('default font size', () => {
  it('is 13px', () => {
    expect(DEFAULT_FONT_SIZE).toBe(13)
  })

  it('sets the line height and chip font of an unformatted cell', () => {
    expect(lineHeightFor({})).toBe(16)
    expect(chipFont({})).toBe(
      'normal 420 13px InterVar, Inter, ui-sans-serif, system-ui, sans-serif',
    )
  })
})

describe('cell type', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('draws bold cells at weight 600', () => {
    expect(chipFont({ bold: true })).toMatch(/^normal 600 13px /)
    expect(chipFont({ bold: true, italic: true })).toMatch(/^italic 600 13px /)
  })

  it('keeps a font size and family set on the cell', () => {
    expect(chipFont({ fontSize: 20, fontFamily: 'Georgia, serif' })).toBe(
      'normal 420 20px Georgia, serif',
    )
  })

  it('tracks text 0.02em of its own size when the canvas can', () => {
    vi.stubGlobal('CanvasRenderingContext2D', TrackingCanvas)
    const ctx = createMockCtx()
    applyCellFont(ctx, {})
    expect(ctx.font).toBe(chipFont({}))
    expect(ctx.letterSpacing).toBe('0.26px')
    applyCellFont(ctx, { fontSize: 20 })
    expect(ctx.letterSpacing).toBe('0.4px')
  })

  it('draws with no tracking when the canvas cannot track', () => {
    const ctx = createMockCtx()
    ctx.letterSpacing = '3px'
    applyCellFont(ctx, {})
    expect(ctx.letterSpacing).toBe('0px')
  })
})
