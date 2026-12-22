export function relativeLuminance(color: unknown): number | null {
  const rgb = _parseRgb(color)
  if (!rgb) return null
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b)
}

const INK_FLIP = 0.1791

export function prefersLightInk(fill: unknown): boolean | null {
  const l = relativeLuminance(fill)
  return l == null ? null : l < INK_FLIP
}

const NEAR_BLACK = 0.1
const NEUTRAL_SPREAD = 32
const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s/i
const DARK_OKLCH_L = 0.6

export function isDarkSurface(color: unknown): boolean {
  const ok = typeof color === 'string' ? OKLCH.exec(color.trim()) : null
  if (ok) return Number(ok[1]) / (ok[2] ? 100 : 1) < DARK_OKLCH_L
  return prefersLightInk(color) === true
}

export function isNearBlack(color: unknown): boolean {
  const rgb = _parseRgb(color)
  if (!rgb) return false
  const spread = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)
  return spread <= NEUTRAL_SPREAD && (relativeLuminance(color) ?? 1) < NEAR_BLACK
}

const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i
const HEX6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i
const RGB = /^rgba?\(\s*(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i

function _parseRgb(color: unknown): { r: number; g: number; b: number } | null {
  if (typeof color !== 'string') return null
  const s = color.trim()
  const h3 = HEX3.exec(s)
  if (h3) {
    const [, r = '', g = '', b = ''] = h3
    return {
      r: parseInt(r + r, 16),
      g: parseInt(g + g, 16),
      b: parseInt(b + b, 16),
    }
  }
  const h6 = HEX6.exec(s)
  if (h6) {
    const [, r = '', g = '', b = ''] = h6
    return { r: parseInt(r, 16), g: parseInt(g, 16), b: parseInt(b, 16) }
  }
  const rgb = RGB.exec(s)
  if (!rgb) return null
  const [, r, g, b, alpha] = rgb
  if (alpha != null && parseFloat(alpha) < (alpha.endsWith('%') ? 100 : 1)) return null
  return { r: Number(r), g: Number(g), b: Number(b) }
}
