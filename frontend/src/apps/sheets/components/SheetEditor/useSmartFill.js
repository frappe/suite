import { applyPattern, detectPattern } from '../../engine/smart-fill.js'
import { cellId } from '../../utils/cells.js'

const PROBE = 8

export function useSmartFill({
  readInputs,
  writeInputs,
  currentSheet,
  getGrid,
  getHistory,
  getIsDirty,
}) {
  async function runSmartFill() {
    const history = getHistory?.()
    const isDirty = getIsDirty?.()
    const grid = getGrid?.()
    if (!grid) return { ok: false, reason: 'no-grid' }
    const sel = grid.getSelection?.()
    if (!sel) return { ok: false, reason: 'no-selection' }
    const sheetName = currentSheet.value

    if (sel.c0 !== sel.c1) return { ok: false, reason: 'single-column-only' }
    const targetCol = sel.c0

    const probeStart = Math.max(0, targetCol - PROBE)
    const probeEnd = targetCol + PROBE
    const inputs = await readInputs(
      { r0: sel.r0, c0: probeStart, r1: sel.r1, c1: probeEnd },
      sheetName,
    )
    const at = (r, c) => inputs[cellId(r, c)] ?? ''

    const exampleRows = []
    const targetRows = []
    for (let r = sel.r0; r <= sel.r1; r++) {
      if (at(r, targetCol) !== '') exampleRows.push(r)
      else targetRows.push(r)
    }
    if (exampleRows.length < 1) return { ok: false, reason: 'no-examples' }
    if (targetRows.length === 0) return { ok: false, reason: 'no-empty-cells' }

    const sourceCols = []
    for (let c = probeStart; c <= probeEnd; c++) {
      if (c !== targetCol && exampleRows.some((r) => at(r, c) !== '')) sourceCols.push(c)
    }
    if (!sourceCols.length) return { ok: false, reason: 'no-source-columns' }

    const examples = exampleRows.map((r) => ({
      target: at(r, targetCol),
      sources: sourceCols.map((c) => at(r, c)),
    }))
    const pattern = detectPattern(examples)
    if (!pattern) return { ok: false, reason: 'no-pattern' }

    const before = {}
    const after = {}
    for (const r of targetRows) {
      const value = applyPattern(
        pattern,
        sourceCols.map((c) => at(r, c)),
      )
      if (value == null) continue
      const id = cellId(r, targetCol)
      before[id] = ''
      after[id] = String(value)
    }
    const writtenIds = Object.keys(after)
    if (writtenIds.length === 0) return { ok: false, reason: 'no-fills' }
    writeInputs(sheetName, after)

    const op = {
      opType: 'fill',
      subSheet: sheetName,
      cellRefs: writtenIds,
      before,
      after,
      summary: `Smart Fill (${pattern.type}, ${writtenIds.length} cells)`,
    }
    history?.pushOp?.(op)
    if (isDirty) isDirty.value = true
    return { ok: true, filled: writtenIds.length, pattern }
  }

  return { runSmartFill }
}
