import { ref, watch } from 'vue'

export const FORMULA_BAR_MAX_ROWS = 5

const EXPANDED_KEY = 'sheets:formula-bar-expanded'

export function formulaBarRows(value, focused, expanded = false) {
  if (expanded) return FORMULA_BAR_MAX_ROWS
  if (!focused) return 1
  return Math.min(FORMULA_BAR_MAX_ROWS, String(value ?? '').split('\n').length)
}

export function useFormulaBarExpanded() {
  let saved = false
  try {
    saved = localStorage.getItem(EXPANDED_KEY) === '1'
  } catch {}
  const expanded = ref(saved)
  watch(expanded, (on) => {
    try {
      localStorage.setItem(EXPANDED_KEY, on ? '1' : '0')
    } catch {}
  })
  return expanded
}

export function isLineBreakKey(e) {
  return e.key === 'Enter' && (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
}
