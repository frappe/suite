import type { Ref } from 'vue'

import type { Grid } from '../../canvas/types.js'
import type { MergeEngine } from '../../engine/merge.js'
import { cellId } from '../../utils/cells.js'

interface MergeOptions {
  getGrid: () => Pick<Grid, 'getSelection' | 'setSelection' | 'render'> | null
  currentSheet: Ref<string>
  merge: MergeEngine
  history: { pushOp(op: unknown): void }
  syncFlags: () => void
  markDirty: () => void
}

export function useMerge({
  getGrid,
  currentSheet,
  merge,
  history,
  syncFlags,
  markDirty,
}: MergeOptions) {
  function toggleMerge() {
    const grid = getGrid()
    if (!grid) return
    const sn = currentSheet.value
    const { r0, c0, r1, c1 } = grid.getSelection()
    const anchor = cellId(r0, c0)
    const masterId = merge.resolveId(anchor, sn)
    const info = merge.getMasterInfo(masterId, sn)
    const beforeMerge = merge.snapshot()
    if (info) {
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
      opType: info ? 'unmerge' : 'merge',
      subSheet: sn,
      cellRefs: [],
      before: {},
      after: {},
      beforeMerge,
      afterMerge,
      summary: info ? 'Unmerged cells' : 'Merged cells',
    }
    history.pushOp(op)
    syncFlags()
    markDirty()
    grid.setSelection(grid.getSelection())
  }

  return { toggleMerge }
}
