import { vi } from 'vitest'

export class TrackingCanvas {
  get letterSpacing(): string {
    return '0px'
  }
}

export function createMockCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    closePath: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    setLineDash: vi.fn(),
    scale: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    letterSpacing: '0px',
    textBaseline: '',
    textAlign: '',
    lineDashOffset: 0,
  }
}

interface MockGeoOptions {
  colWidths?: { [c: number]: number }
  rowHeights?: { [r: number]: number }
}

export function createMockGeo({ colWidths = {}, rowHeights = {} }: MockGeoOptions = {}) {
  const cw = vi.fn((c: number) => colWidths[c] ?? 100)
  const rh = vi.fn((r: number) => rowHeights[r] ?? 24)
  const colX = vi.fn((c: number) => 50 + c * 100)
  const rowY = vi.fn((r: number) => 24 + r * 24)
  return {
    cw,
    rh,
    colX,
    rowY,
    firstVisCol: vi.fn(() => 0),
    firstVisRow: vi.fn(() => 0),
    lastVisCol: vi.fn(() => 5),
    lastVisRow: vi.fn(() => 10),
    frozenW: vi.fn(() => 0),
    frozenH: vi.fn(() => 0),
    totalRows: vi.fn(() => 1000),
    totalCols: vi.fn(() => 26),
    hiddenByHandFrom: vi.fn((r: number) => rh(r) === 0),
  }
}

function oklchLuminance(colour: string): number {
  const m = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(colour)
  if (!m) throw new Error(`not an oklch colour: ${colour}`)
  const [L, C, h] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180]
  const a = C * Math.cos(h),
    b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const r = clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s)
  const g = clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s)
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s)
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl
}

export function contrast(a: string, b: string): number {
  const [la, lb] = [oklchLuminance(a), oklchLuminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
