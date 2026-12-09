export const COL_HEADER_H = 28
export const ROW_HEADER_W = 50
export const GRID_LINE = 0.5
export const FRAME_W = 1.5
export const SCROLLBAR_THICK = 12
export const SEL_ALPHA = 0.06

export {
  DEFAULT_COL_W,
  DEFAULT_ROW_H,
  DEFAULT_FONT_SIZE,
  DEFAULT_TOTAL_ROWS,
  DEFAULT_TOTAL_COLS,
} from '../core/view-model.js'

function _token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return val || fallback
}

export const COLORS = {
  get white() {
    return _token('--surface-base', '#FFFFFF')
  },
  get gridLine() {
    return _token('--outline-gray-2', '#E2E2E2')
  },
  get headerBg() {
    return _token('--surface-gray-1', '#F8F8F8')
  },
  get headerEdge() {
    return _token('--surface-gray-6', '#999999')
  },
  get headerText() {
    return _token('--ink-gray-5', '#7C7C7C')
  },
  get cellText() {
    return _token('--ink-gray-7', '#525252')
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
    return _token('--surface-gray-4', '#E2E2E2')
  },
  get fullHeader() {
    return _token('--surface-gray-5', '#C7C7C7')
  },
  get fullHeaderLine() {
    return _token('--surface-gray-7', '#7C7C7C')
  },
  get filterOutline() {
    return _token('--ink-green-3', '#15803D')
  },
  get activeHeaderLine() {
    return _token('--surface-gray-5', '#C7C7C7')
  },
  get freezeLine() {
    return _token('--ink-gray-7', '#525252')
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
}
