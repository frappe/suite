import { ref } from 'vue'

import { formatPainterOps } from '../../engine/format-painter.js'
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
  usedExtent,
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

  function setFontFamily(fontFamily) {
    _formatOp('setFontFamily', [fontFamily], _patchOps({ fontFamily }))
  }

  function setColor(key, value) {
    _formatOp('setColor', [key, value], _patchOps({ [key]: value }))
  }

  async function _clearTypedFormats() {
    const sn = currentSheet.value
    const all = getGrid()?.getSelection()
    const used = usedExtent?.()
    const sel =
      all && used
        ? { ...all, r1: Math.min(all.r1, used.maxRow), c1: Math.min(all.c1, used.maxCol) }
        : all
    const small = sel && (sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1) <= 10000
    const engineFmts = small && readEngineFormats ? await readEngineFormats(sel, sn) : {}
    const engineIds = Object.keys(engineFmts)
    if (engineIds.length) await clearEngineFormats?.(engineIds, sn)
  }

  async function setNumberFormat(numberFormat) {
    const ids = selectionIds()
    if (!numberFormat) await _clearTypedFormats()
    const apply = (_, sn) => formats.applyToRange(ids, { numberFormat }, sn)
    _formatOp('setNumberFormat', [numberFormat], { cols: apply, rows: apply, cells: apply })
  }

  async function paintFormat(source) {
    if (!source.numberFormat) await _clearTypedFormats()
    _formatOp('paintFormat', [source], formatPainterOps(formats, source))
  }

  async function clearFormatting() {
    await _clearTypedFormats()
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
    setFontFamily,
    clearFormatting,
    setNumberFormat,
    paintFormat,
    getLastAction,
    recordAction,
  }
}
