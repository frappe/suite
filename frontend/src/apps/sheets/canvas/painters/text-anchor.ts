import { DEFAULT_FONT_SIZE } from '../constants.js'

const CAP_HEIGHT_EM = 0.727

export function cellMidY(y: number, h: number): number {
  return y + (h + 1) / 2
}

export function centredBaseline(midY: number, capHeight: number): number {
  return midY + capHeight / 2
}

export function firstLineMid(
  y: number,
  h: number,
  valign: string | undefined,
  lines: number,
  lineH: number,
): number {
  const totalH = lines * lineH
  if (valign === 'top') return y + lineH / 2 + 2
  if (valign === 'bottom') return y + h - totalH + lineH / 2 - 2
  return y + 1 + Math.max(lineH / 2, (h - 1 - totalH) / 2 + lineH / 2)
}

export function createCapHeight(ctx: CanvasRenderingContext2D): () => number {
  const cache = new Map<string, number>()
  return () => {
    const font = ctx.font
    let cap = cache.get(font)
    if (cap === undefined) {
      const baseline = ctx.textBaseline
      ctx.textBaseline = 'alphabetic'
      cap = ctx.measureText('H').actualBoundingBoxAscent
      ctx.textBaseline = baseline
      if (!(cap > 0)) cap = _fontPx(font) * CAP_HEIGHT_EM
      if (_fontsReady()) cache.set(font, cap)
    }
    return cap
  }
}

function _fontsReady(): boolean {
  return typeof document === 'undefined' || document.fonts?.status !== 'loading'
}

function _fontPx(font: string): number {
  const m = /(\d+(?:\.\d+)?)px/.exec(font)
  return m ? Number(m[1]) : DEFAULT_FONT_SIZE
}
