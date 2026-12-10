export const FORMULA_BAR_MAX_ROWS = 5

export function formulaBarRows(value, focused) {
  if (!focused) return 1
  return Math.min(FORMULA_BAR_MAX_ROWS, String(value ?? '').split('\n').length)
}

export function isLineBreakKey(e) {
  return e.key === 'Enter' && (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
}
