import { reactive } from 'vue'

export function useHiddenRows({ getGrid, currentSheet, sortFilter, onPainted, onFailure }) {
  const manualHiddenRows = reactive(new Set())

  function paintHiddenRows() {
    const filterHidden = sortFilter.computeHiddenRows(currentSheet.value)
    const grid = getGrid()
    grid?.setHiddenRows(new Set([...filterHidden, ...manualHiddenRows]))
    grid?.setFilterHiddenRows([...filterHidden].filter((r) => !manualHiddenRows.has(r)))
    onPainted()
  }

  function applyHiddenRows() {
    const sn = currentSheet.value
    sortFilter
      .refresh(sn)
      .then(() => {
        if (currentSheet.value === sn) paintHiddenRows()
      })
      .catch(onFailure)
  }

  function hideRowsByHand(rows) {
    for (const r of rows) manualHiddenRows.add(r)
    paintHiddenRows()
    applyHiddenRows()
  }

  function unhideAllRowsByHand() {
    manualHiddenRows.clear()
    paintHiddenRows()
    applyHiddenRows()
  }

  return {
    manualHiddenRows,
    applyHiddenRows,
    hideRowsByHand,
    unhideAllRowsByHand,
  }
}
