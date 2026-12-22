import { FONT_FAMILY_STACK } from '../utils/font-stacks.js'

export const COL_HEADER_H = 26
export const ROW_HEADER_W = 50
export const GRID_LINE = 0.5
export const FRAME_W = 1.5
export const OUTLINE_W = 1
export const ACTIVE_W = 2
export const SCROLLBAR_THICK = 12
export const SEL_ALPHA = 0.06
export const MOVE_ALPHA = 0.1

export {
  DEFAULT_COL_W,
  DEFAULT_ROW_H,
  DEFAULT_FONT_SIZE,
  DEFAULT_TOTAL_ROWS,
  DEFAULT_TOTAL_COLS,
} from '../core/view-model.js'

export const FONT_FAMILY = FONT_FAMILY_STACK.inter
export const TEXT_WEIGHT = 420
export const BOLD_WEIGHT = 600
export const HEADER_FONT_SIZE = 12
export const HEADER_WEIGHT = 500
export const MARKED_HEADER_WEIGHT = 600
const TRACKING_EM = 0.02

export function trackingPx(fontPx: number): number {
  const canvas = globalThis.CanvasRenderingContext2D
  return canvas && 'letterSpacing' in canvas.prototype ? fontPx * TRACKING_EM : 0
}

export function setTracking(ctx: { letterSpacing?: string }, fontPx: number): void {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${trackingPx(fontPx)}px`
}

function _token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return val || fallback
}

const CSS_VAR = /^var\((--[\w-]+)\)$/

export function isThemeToken(colour: string): boolean {
  return CSS_VAR.test(colour)
}

export function cssColor(colour: string, fallback: string): string {
  const name = CSS_VAR.exec(colour)?.[1]
  return name ? _token(name, fallback) : colour
}

export const COLORS = {
  get white() {
    return _token('--surface-base', '#FFFFFF')
  },
  get gridLine() {
    return _token('--outline-gray-2', '#E2E2E2')
  },
  get headerBg() {
    return _token('--surface-base', '#FFFFFF')
  },
  get headerText() {
    return _token('--ink-gray-7', '#525252')
  },
  get cellText() {
    return _token('--ink-gray-8', '#262626')
  },
  get autoBorder() {
    return _token('--ink-gray-9', '#171717')
  },
  get activeHeaderText() {
    return _token('--ink-gray-9', '#171717')
  },
  get inkOnLight() {
    return _token('--gray-950', '#171717')
  },
  get inkOnDark() {
    return _token('--gray-50', '#FAFAFA')
  },
  get sparkline() {
    return _token('--ink-teal-7', '#0F766E')
  },
  get selFill() {
    return _token('--ink-gray-9', '#171717')
  },
  get selBorder() {
    return _token('--ink-gray-9', '#171717')
  },
  get selHandle() {
    return _token('--ink-gray-9', '#171717')
  },
  get activeHeader() {
    return _token('--surface-gray-2', '#F3F3F3')
  },
  get fullHeader() {
    return _token('--ink-gray-9', '#171717')
  },
  get fullHeaderText() {
    return _token('--ink-base', '#FFFFFF')
  },
  get fullHeaderLine() {
    return _token('--ink-gray-7', '#525252')
  },
  get fullHeaderMarker() {
    return _token('--ink-gray-5', '#7C7C7C')
  },
  get fillPreview() {
    return _token('--outline-gray-5', '#7C7C7C')
  },
  get filterOutline() {
    return _token('--ink-green-3', '#15803D')
  },
  get activeHeaderLine() {
    return _token('--surface-gray-5', '#C7C7C7')
  },
  get freezeLine() {
    return _token('--surface-gray-5', '#C7C7C7')
  },
  get pickerFill() {
    return _token('--surface-gray-2', 'rgba(23, 23, 23, 0.05)')
  },
  get pickerBorder() {
    return _token('--ink-gray-7', '#525252')
  },
  get chipFill() {
    return _token('--surface-gray-3', '#EDEDED')
  },
  get chipCaret() {
    return _token('--ink-gray-7', '#525252')
  },
  get invalidMark() {
    return _token('--ink-red-5', '#D93025')
  },
  get noteMark() {
    return _token('--ink-red-5', '#E8523A')
  },
  get hyperlink() {
    return _token('--ink-blue-link', '#007BE0')
  },
  get diffOverlay() {
    return _token('--ink-cyan-7', '#0E7490')
  },
  get checkbox() {
    return _token('--ink-gray-5', '#6B7280')
  },
  get checkboxTick() {
    return _token('--ink-base', '#FFFFFF')
  },
}
