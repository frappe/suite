export interface SelectionState {
  selected: string[]
  anchor: string | null
  base: string[]
}

export function toggleSelection(
  state: SelectionState,
  node: string,
  visible: readonly string[],
  range = false,
): SelectionState {
  if (range && state.anchor) {
    const from = visible.indexOf(state.anchor)
    const to = visible.indexOf(node)
    if (from >= 0 && to >= 0) {
      const additions = visible.slice(Math.min(from, to), Math.max(from, to) + 1)
      return {
        selected: [...new Set([...state.base, ...additions])],
        anchor: state.anchor,
        base: state.base,
      }
    }
  }
  const selected = state.selected.includes(node)
    ? state.selected.filter((item) => item !== node)
    : [...state.selected, node]
  return { selected, anchor: node, base: selected }
}

export function extendSelection(
  state: SelectionState,
  from: string,
  to: string,
  visible: readonly string[],
): SelectionState {
  const anchor = state.anchor !== null && visible.includes(state.anchor) ? state.anchor : null
  const run = anchor ? state : { selected: state.selected, anchor: from, base: state.selected }
  return toggleSelection(run, to, visible, true)
}

export function selectionOf(selected: readonly string[]): SelectionState {
  return { selected: [...selected], anchor: selected.at(-1) ?? null, base: [...selected] }
}

export function selectAllLoaded(visible: readonly string[]): SelectionState {
  return selectionOf(visible)
}

export function clearSelection(): SelectionState {
  return { selected: [], anchor: null, base: [] }
}
