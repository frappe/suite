import { ref } from 'vue'

import { formatScope } from '../../engine/format-scope.js'

export function useToolbar({
  currentSheet,
  formats,
  getGrid,
  history,
  selectionIds,
  getScope,
  syncFlags,
  markDirty,
  readEngineFormats,
  clearEngineFormats,
}) {
  const activeFormat = ref({})

  let lastAction = null

  function refreshActiveFormat() {
    activeFormat.value = formats.get(getGrid()?.getActiveCell() ?? 'A1', currentSheet.value)
  }

  function _captureCells(ids, sn) {
    const out = {}
    for (const id of ids) out[id] = formats.getCellFormat(id, sn) || null
    return out
  }
  function _captureCols(cols, sn) {
    const out = {}
    for (const c of cols) out[c] = formats.getCol(c, sn) || null
    return out
  }
  function _captureRows(rows, sn) {
    const out = {}
    for (const r of rows) out[r] = formats.getRow(r, sn) || null
    return out
  }

  function _scope() {
    const s = getScope?.()
    return s ? formatScope(s.rect, s.totalRows, s.totalCols) : { kind: 'cells' }
  }

  function _formatOp(kind, args, ops) {
    const sn = currentSheet.value
    const scope = _scope()
    const op = { opType: 'format', subSheet: sn }
    if (scope.kind === 'cols') {
      op.beforeCols = _captureCols(scope.cols, sn)
      ops.cols(scope.cols, sn)
      op.afterCols = _captureCols(scope.cols, sn)
    } else if (scope.kind === 'rows') {
      op.beforeRows = _captureRows(scope.rows, sn)
      ops.rows(scope.rows, sn)
      op.afterRows = _captureRows(scope.rows, sn)
    } else {
      const ids = selectionIds()
      op.beforeFormats = _captureCells(ids, sn)
      ops.cells(ids, sn)
      op.afterFormats = _captureCells(ids, sn)
    }
    history.pushOp(op)
    getGrid()?.render()
    refreshActiveFormat()
    syncFlags()
    markDirty?.()
    lastAction = { kind, args }
  }

  function toggleFmt(key) {
    _formatOp('toggleFmt', [key], {
      cols: (cols, sn) => formats.toggleColumns(cols, key, sn),
      rows: (rows, sn) => formats.toggleRows(rows, key, sn),
      cells: (ids, sn) => formats.toggleRange(ids, key, sn),
    })
  }

  function setAlign(align) {
    _formatOp('setAlign', [align], _patchOps({ align }))
  }

  function setValign(valign) {
    _formatOp('setValign', [valign], _patchOps({ valign }))
  }

  function setColor(key, value) {
    _formatOp('setColor', [key, value], _patchOps({ [key]: value }))
  }

  async function clearFormatting() {
    const sn = currentSheet.value
    const sel = getGrid()?.getSelection()
    const small = sel && (sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1) <= 10000
    const engineFmts = small && readEngineFormats ? await readEngineFormats(sel, sn) : {}
    const engineIds = Object.keys(engineFmts)
    if (engineIds.length) await clearEngineFormats?.(engineIds, sn)
    _formatOp('clearFormatting', [], {
      cols: (cols, sn) => formats.clearColumns(cols, sn),
      rows: (rows, sn) => formats.clearRows(rows, sn),
      cells: (ids, sn) => {
        for (const id of ids) formats.clear(id, sn)
      },
    })
  }

  function _patchOps(patch) {
    return {
      cols: (cols, sn) => formats.applyToColumns(cols, patch, sn),
      rows: (rows, sn) => formats.applyToRows(rows, patch, sn),
      cells: (ids, sn) => formats.applyToRange(ids, patch, sn),
    }
  }

  function getLastAction() {
    return lastAction
  }
  function recordAction(kind, args) {
    lastAction = { kind, args }
  }

  return {
    activeFormat,
    refreshActiveFormat,
    toggleFmt,
    setAlign,
    setValign,
    setColor,
    clearFormatting,
    getLastAction,
    recordAction,
  }
}
