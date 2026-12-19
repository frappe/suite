const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const RGB = /^rgba?\(\s*(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)\s*(?:[,/][^)]*)?\)$/i
const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)(%?)\s+([\d.]+)(?:deg)?\s*(?:\/[^)]*)?\)$/i

export function cssColourToHex(colour: string): string | null {
  const s = colour.trim()
  const hex = HEX.exec(s)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    return '#' + full.toLowerCase()
  }
  const rgb = RGB.exec(s)
  if (rgb) return _hex(Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255)
  const ok = OKLCH.exec(s)
  if (!ok) return null
  const l = Number(ok[1]) / (ok[2] ? 100 : 1)
  const c = Number(ok[3]) * (ok[4] ? 0.004 : 1)
  const h = (Number(ok[5]) * Math.PI) / 180
  return _oklabToHex(l, c * Math.cos(h), c * Math.sin(h))
}

function _oklabToHex(L: number, a: number, b: number): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const gamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
  return _hex(
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  )
}

function _hex(...channels: number[]): string {
  return (
    '#' +
    channels
      .map((v) =>
        Math.round(Math.min(1, Math.max(0, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
