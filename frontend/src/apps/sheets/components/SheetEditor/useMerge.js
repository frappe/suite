import { cellId } from '../../utils/cells.js'

export function useMerge({ getGrid, currentSheet, merge, history, syncFlags, markDirty }) {
  function toggleMerge() {
    const grid = getGrid()
    if (!grid) return
    const sn = currentSheet.value
    const { r0, c0, r1, c1 } = grid.getSelection()
    const anchor = cellId(r0, c0)
    const masterId = merge.resolveId(anchor, sn)
    const wasMaster = merge.isMaster(masterId, sn)
    const beforeMerge = merge.snapshot()
    if (wasMaster) {
      const info = merge.getMasterInfo(masterId, sn)
      merge.unmerge(info.r, info.c, info.r + info.rowSpan - 1, info.c + info.colSpan - 1, sn)
    } else {
      if (r0 === r1 && c0 === c1) return
      merge.merge(r0, c0, r1, c1, sn)
    }
    const afterMerge = merge.snapshot()
    if (JSON.stringify(beforeMerge) === JSON.stringify(afterMerge)) {
      grid.render()
      return
    }
    const op = {
      opType: wasMaster ? 'unmerge' : 'merge',
      subSheet: sn,
      cellRefs: [],
      before: {},
      after: {},
      beforeMerge,
      afterMerge,
      summary: wasMaster ? 'Unmerged cells' : 'Merged cells',
    }
    history.pushOp(op)
    syncFlags()
    markDirty()
    if (wasMaster) grid.render()
    else grid.setSelection(grid.getSelection())
  }

  return { toggleMerge }
}
