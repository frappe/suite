import { computed, ref } from 'vue'

import {
  clearSelection,
  extendSelection,
  selectAllLoaded,
  selectionOf,
  toggleSelection,
  type SelectionState,
} from './selection'

export function useListingSelection(ids: () => readonly string[]) {
  const state = ref<SelectionState>(clearSelection())
  const selecting = ref(false)
  const selected = computed({
    get: () => state.value.selected,
    set: (next: string[]) => {
      state.value = selectionOf(next)
    },
  })
  const selectionMode = computed(() => selecting.value || state.value.selected.length > 0)

  return {
    selected,
    selectionMode,
    toggle(id: string, range: boolean) {
      state.value = toggleSelection(state.value, id, ids(), range)
    },
    extend(from: string, to: string) {
      state.value = extendSelection(state.value, from, to, ids())
    },
    selectAll() {
      state.value = selectAllLoaded(ids())
    },
    start() {
      selecting.value = true
    },
    clear() {
      state.value = clearSelection()
      selecting.value = false
    },
    keepOnly(kept: string[]) {
      state.value = { selected: kept, anchor: null, base: kept }
      if (!kept.length) selecting.value = false
    },
  }
}
