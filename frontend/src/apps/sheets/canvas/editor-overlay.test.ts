import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createOverlay } from './overlay.js'
import { TrackingCanvas } from './painters/test-utils.js'

const ASC = 0.97
const DESC = 0.24
const CAP = 0.73

const px = (v: string) => parseFloat(v)

beforeEach(() => {
  class FakeOffscreenCanvas {
    getContext() {
      const ctx = {
        font: '13px Inter',
        textBaseline: 'alphabetic',
        measureText() {
          const size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(ctx.font)![1])
          return {
            width: 0,
            fontBoundingBoxAscent: size * ASC,
            fontBoundingBoxDescent: size * DESC,
            actualBoundingBoxAscent: size * CAP,
          }
        },
      }
      return ctx
    }
  }
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function layout(x: number, y: number, w: number, h: number, fontSize = 13, zoom = 1) {
  const overlay = createOverlay(document.body)
  overlay.position(x, y, w, h, { fontSize }, zoom)
  const s = overlay.el.style
  const size = px(s.fontSize)
  const lineH = px(s.lineHeight)
  const contentTop = px(s.top) + px(s.borderTopWidth) + px(s.paddingTop)
  const baseline = contentTop + (lineH - size * (ASC + DESC)) / 2 + size * ASC
  return {
    s,
    capCentre: baseline - (size * CAP) / 2,
    textLeft: px(s.left) + px(s.borderLeftWidth) + px(s.paddingLeft),
  }
}

describe('in-cell editor lines up with the canvas', () => {
  for (const h of [21, 24, 25, 28, 40]) {
    it(`centres the capitals where the canvas does in a ${h}px row`, () => {
      expect(layout(150, 48, 100, h).capCentre).toBeCloseTo(48 + (h + 1) / 2, 5)
    })
  }

  it('follows the zoom', () => {
    const { capCentre, textLeft } = layout(150, 48, 100, 24, 13, 0.8)
    expect(capCentre).toBeCloseTo(38.4 + (19.2 + 0.8) / 2, 5)
    expect(textLeft).toBeCloseTo(120 + 4 * 0.8, 5)
  })

  it('starts the text 4px into the cell, like the canvas', () => {
    expect(layout(150, 48, 100, 24).textLeft).toBe(154)
  })

  it('adds no letter spacing the canvas does not draw', () => {
    expect(layout(150, 48, 100, 24).s.letterSpacing).toMatch(/^(0|0px|normal)?$/)
  })

  it('tracks the text 0.02em of its zoomed size when the canvas tracks', () => {
    vi.stubGlobal('CanvasRenderingContext2D', TrackingCanvas)
    expect(px(layout(150, 48, 100, 24, 13, 1.25).s.letterSpacing)).toBeCloseTo(0.325, 6)
    expect(px(layout(150, 48, 100, 24, 20, 1).s.letterSpacing)).toBeCloseTo(0.4, 6)
  })

  for (const zoom of [1, 1.5, 2])
    for (const dpr of [1, 2])
      it(`draws the active cell's 2px border, outer pixel on the gridline, at ${zoom * 100}% DPR ${dpr}`, () => {
        vi.stubGlobal('devicePixelRatio', dpr)
        const { s, textLeft } = layout(150, 48, 100, 24, 13, zoom)
        expect([px(s.left), px(s.top), px(s.width), px(s.height)]).toEqual([
          150 * zoom,
          48 * zoom,
          101 * zoom,
          25 * zoom,
        ])
        expect(px(s.borderTopWidth)).toBe(2 * zoom)
        expect(textLeft).toBeCloseTo(154 * zoom, 5)
      })
})
