export function autoCloseKey(
  key: string,
  value: string,
  selStart: number,
  selEnd: number,
): { value: string; caret: number } | null {
  if (!value.startsWith('=')) return null

  if (key === '(') {
    const inner = value.slice(selStart, selEnd)
    const next = value.slice(0, selStart) + '(' + inner + ')' + value.slice(selEnd)
    const caret = selStart === selEnd ? selStart + 1 : selEnd + 2
    return { value: next, caret }
  }

  if (selStart !== selEnd) return null

  if (key === ')' && value[selStart] === ')') {
    return { value, caret: selStart + 1 }
  }

  if (key === 'Backspace' && value[selStart - 1] === '(' && value[selStart] === ')') {
    const next = value.slice(0, selStart - 1) + value.slice(selStart + 1)
    return { value: next, caret: selStart - 1 }
  }

  return null
}
