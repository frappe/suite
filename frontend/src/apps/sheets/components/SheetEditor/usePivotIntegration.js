import { computed, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import { COL_HEADER_H, ROW_HEADER_W } from '../../canvas/constants'
import {
  computePivotModel,
  computePivotModelAsync,
  parseRangeRect,
  pivotDrillDown,
  pivotExtent,
  rangeReader,
  writePivotToSheet,
} from '../../engine/pivot.js'
import { cellId, colLabel, parseCellId } from '../../utils/cells.js'
import { overlayRectStyle } from '../../utils/overlay-rect.js'
import { showFailure } from './feedback'

const PIVOT_HEADER_FORMAT = { bold: true, backgroundColor: '#d9e0e8' }

function _rectContains(ext, row, col) {
  return !!ext && row >= ext.r0 && row <= ext.r1 && col >= ext.c0 && col <= ext.c1
}

function _rectIntersects(ext, sel) {
  return (
    !!ext && !!sel && sel.r0 <= ext.r1 && sel.r1 >= ext.r0 && sel.c0 <= ext.c1 && sel.c1 >= ext.c0
  )
}

/**
 * @param {{
 *   pivot: object,
 *   cells: {
 *     readRange: (sn: string, rect: object) => Promise<string[][]>,
 *     readSheet: (sn: string) => Promise<{ inputs: string[][] }>,
 *     write: (sn: string, map: Record<string, string>) => void,
 *     clear: (sn: string, rect: object) => void,
 *     addSheet: (name: string) => void,
 *     idle: () => Promise<void>,
 *   },
 *   sheetNames: () => string[],
 *   formats: object,
 *   currentSheet: import('vue').Ref<string>,
 *   activeCell: import('vue').Ref<string>,
 *   renderVersion: import('vue').Ref<number>,
 *   getGrid: () => object | null,
 *   contextMenu: { open: boolean },
 *   switchSheet: (name: string) => void,
 *   syncNames: () => void,
 *   history: { push: () => void },
 *   isDirty: { value: boolean },
 *   repopulateGrid: () => void,
 *   showPivot?: (id: string, table: readonly unknown[][], write: () => void) => void,
 * }} opts
 */
export function usePivotIntegration({
  pivot,
  cells,
  sheetNames,
  formats,
  currentSheet,
  activeCell,
  renderVersion,
  getGrid,
  contextMenu,
  switchSheet,
  syncNames,
  history,
  isDirty,
  repopulateGrid,
  showPivot = (_id, _table, write) => write(),
}) {
  const pivotDialogOpen = ref(false)
  const pivotInitialRange = ref('')
  const pivotEditId = ref('')
  /** @type {import('vue').Ref<import('../../engine/pivot').PivotConfig | null>} */
  const pivotEditConfig = ref(null)
  const pivotVersion = ref(0)
  const pivotBuilding = ref(false)

  pivot.setOnChange?.(() => {
    pivotVersion.value++
  })

  const activePivotConfig = computed(() => {
    void pivotVersion.value
    void renderVersion.value
    const candidates = pivot.list().filter((p) => p.outputSheet === currentSheet.value)
    if (!candidates.length) return null
    const cell = parseCellId(activeCell?.value || '')
    if (cell) {
      const hit = candidates
        .filter((p) => _rectContains(p._extent, cell.row, cell.col))
        .sort((a, b) => a._extent.r0 - b._extent.r0 || a._extent.c0 - b._extent.c0)[0]
      if (hit) return hit
    }
    return candidates.length === 1 ? candidates[0] : null
  })

  const pivotSheetNames = computed(() => {
    void pivotVersion.value
    return new Set(pivot.list().map((p) => p.outputSheet))
  })

  function isPivotSheet(name) {
    return pivotSheetNames.value.has(name)
  }

  watch(
    activePivotConfig,
    (cfg) => {
      if (!cfg || cfg._extent) return
      _outputExtentAt(cfg.outputSheet, cfg.anchorRow || 0, cfg.anchorCol || 0)
        .then((ext) => {
          if (!ext || cfg._extent) return
          pivot.setExtent(cfg.id, ext)
          _restyleHeaderAndTotal(cfg.outputSheet, ext)
          pivotVersion.value++
        })
        .catch((e) => console.error('[sheets] reading pivot output failed', e))
    },
    { immediate: true },
  )

  const pivotFabStyle = computed(() => {
    void pivotVersion.value
    void renderVersion.value
    const cfg = activePivotConfig.value
    const grid = getGrid()
    const ext = cfg?._extent
    if (!grid || !ext) return null
    const rect = grid.getCellRect?.(ext.r1, ext.c0)
    if (!rect) return null
    const zoom = grid.getZoom?.() ?? 1
    const top = rect.y + rect.height + 6
    if (top < COL_HEADER_H * zoom || rect.x + rect.width < ROW_HEADER_W * zoom) {
      return null
    }
    return { top: top + 'px', left: rect.x + 'px' }
  })

  const pivotHighlightStyle = computed(() => {
    void pivotVersion.value
    void renderVersion.value
    const cfg = activePivotConfig.value
    const grid = getGrid()
    const ext = cfg?._extent
    if (!grid || !ext) return null
    const tl = grid.getCellRect?.(ext.r0, ext.c0)
    const br = grid.getCellRect?.(ext.r1, ext.c1)
    if (!tl || !br) return null
    const zoom = grid.getZoom?.() ?? 1
    const vp = grid.getViewportSize?.()
    const viewW = vp?.w || Infinity
    const viewH = vp?.h || Infinity
    return overlayRectStyle(tl, br, {
      headerX: ROW_HEADER_W * zoom,
      headerY: COL_HEADER_H * zoom,
      viewW,
      viewH,
    })
  })

  /** @type {{ label: string, icon: string, theme?: 'red', onClick: () => void }[]} */
  const pivotBannerMenuOptions = [
    { label: 'Edit pivot', icon: 'lucide-edit-2', onClick: onPivotEdit },
    { label: 'Delete pivot', icon: 'lucide-trash-2', theme: 'red', onClick: onPivotDelete },
  ]

  function openPivotDialog() {
    contextMenu.open = false
    const grid = getGrid()
    const sel = grid?.getSelection()
    pivotInitialRange.value = sel
      ? `${colLabel(sel.c0)}${sel.r0 + 1}:${colLabel(sel.c1)}${sel.r1 + 1}`
      : ''
    pivotEditId.value = ''
    pivotEditConfig.value = null
    pivotDialogOpen.value = true
  }

  function onPivotEdit() {
    const cfg = activePivotConfig.value
    if (!cfg) return
    pivotEditId.value = cfg.id
    pivotEditConfig.value = { ...cfg }
    pivotInitialRange.value = cfg.sourceRange || ''
    pivotDialogOpen.value = true
  }

  async function onPivotRefresh() {
    const cfg = activePivotConfig.value
    if (!cfg) return
    await _applyPivotOutput(cfg)
    repopulateGrid()
  }

  function onPivotDelete() {
    const cfg = activePivotConfig.value
    if (!cfg) return
    _models.delete(cfg.id)
    pivot.remove(cfg.id)
  }

  const _models = new Map()

  async function _sourceReader(config) {
    const rect = parseRangeRect(config.sourceRange)
    if (!rect) return null
    return rangeReader(rect, await cells.readRange(config.sourceSheet, rect))
  }

  function _clearPivotRect(sheetName, extent) {
    if (!extent) return
    cells.clear(sheetName, extent)
    for (let r = extent.r0; r <= extent.r1; r++)
      for (let c = extent.c0; c <= extent.c1; c++) formats?.clear?.(cellId(r, c), sheetName)
  }

  let _buildToken = 0
  async function _applyPivotOutput(config) {
    const token = ++_buildToken
    pivotBuilding.value = true
    try {
      const read = await _sourceReader(config)
      if (token !== _buildToken) return
      const model = read
        ? await computePivotModelAsync(config, read, {
            onYield: () => _yieldUnlessSuperseded(token),
          })
        : null
      if (token !== _buildToken) return
      _models.set(config.id, model)
      const table = model?.table ?? []
      const ar = config.anchorRow || 0
      const ac = config.anchorCol || 0
      const prevExtent = pivot.get(config.id)?._extent ?? null
      const out = {}
      showPivot(config.id, table, () => {
        writePivotToSheet(
          table,
          config.outputSheet,
          (id, val) => (out[id] = String(val)),
          (sh, ext) => _clearPivotRect(sh, ext),
          { row: ar, col: ac },
          prevExtent,
        )
        cells.write(config.outputSheet, out)
      })
      pivot.setExtent(config.id, pivotExtent(table, ar, ac))
      _styleHeaderAndTotal(table, config.outputSheet, ar, ac)
    } finally {
      if (token === _buildToken) pivotBuilding.value = false
    }
  }

  function _yieldUnlessSuperseded(token) {
    return new Promise((res) => setTimeout(() => res(token === _buildToken), 0))
  }

  async function _outputExtentAt(sheetName, ar, ac) {
    const { inputs } = await cells.readSheet(sheetName)
    const has = (r, c) => (inputs[r]?.[c] ?? '') !== ''
    if (!has(ar, ac)) return null
    let lastCol = ac
    while (has(ar, lastCol + 1)) lastCol++
    let lastRow = ar
    while (has(lastRow + 1, ac)) lastRow++
    return { r0: ar, c0: ac, r1: lastRow, c1: lastCol }
  }

  function _restyleHeaderAndTotal(outputSheet, ext) {
    if (!formats?.set || !ext) return
    for (let c = ext.c0; c <= ext.c1; c++) {
      formats.set(cellId(ext.r0, c), PIVOT_HEADER_FORMAT, outputSheet)
      if (ext.r1 > ext.r0) formats.set(cellId(ext.r1, c), PIVOT_HEADER_FORMAT, outputSheet)
    }
  }

  function _styleHeaderAndTotal(table, outputSheet, anchorRow = 0, anchorCol = 0) {
    if (!formats?.set || !table.length) return
    const cols = table[0]?.length || 0
    const lastRow = anchorRow + table.length - 1
    for (let c = 0; c < cols; c++) {
      formats.set(cellId(anchorRow, anchorCol + c), PIVOT_HEADER_FORMAT, outputSheet)
      if (lastRow > anchorRow) {
        formats.set(cellId(lastRow, anchorCol + c), PIVOT_HEADER_FORMAT, outputSheet)
      }
    }
  }

  function drillDownAt(r, c) {
    const cfg = activePivotConfig.value
    if (!cfg || !_rectContains(cfg._extent, r, c)) return false
    const lr = r - (cfg.anchorRow || 0)
    const lc = c - (cfg.anchorCol || 0)
    if (lr < 1 || lc < 0) return false
    _drillDown(cfg, lr, lc).catch((e) =>
      showFailure(__("Couldn't show the rows behind this value"), e),
    )
    return true
  }

  async function _drillDown(cfg, lr, lc) {
    let model = _models.get(cfg.id)
    if (!model) {
      const read = await _sourceReader(cfg)
      model = read ? computePivotModel(cfg, read) : null
      _models.set(cfg.id, model)
    }
    const res = pivotDrillDown(model, lr, lc)
    if (!res || !res.rows.length) return

    const existing = sheetNames()
    let name = 'Drill-down'
    let n = 2
    while (existing.includes(name)) name = `Drill-down ${n++}`
    cells.addSheet(name)

    const table = [res.headers, ...res.rows]
    const out = {}
    for (let rr = 0; rr < table.length; rr++) {
      const tr = table[rr]
      for (let cc = 0; cc < tr.length; cc++) {
        const v = tr[cc]
        if (v === null || v === undefined || v === '') continue
        out[cellId(rr, cc)] = String(v)
      }
    }
    cells.write(name, out)
    await cells.idle()
    syncNames()
    if (formats?.set) {
      for (let cc = 0; cc < res.headers.length; cc++)
        formats.set(cellId(0, cc), { bold: true }, name)
    }

    switchSheet(name)
    repopulateGrid()
    history.push()
    isDirty.value = true
  }

  async function recomputePivotsForSheet(srcSheet) {
    if (!pivot.affectsPivot(srcSheet)) return
    for (const cfg of pivot.list()) {
      if (cfg.sourceSheet === srcSheet) await _applyPivotOutput(cfg)
    }
    repopulateGrid()
  }

  const _madeFrom = new Map()

  function returnTabFor(outputSheet) {
    return _madeFrom.get(outputSheet) ?? null
  }

  async function onPivotConfirm(config) {
    const existing = sheetNames()
    let id, outputSheet
    if (config.id) {
      const old = pivot.get(config.id)
      outputSheet = old?.outputSheet || `Pivot – ${config.rows.join(', ')}`
      pivot.update(config.id, { ...config, outputSheet })
      id = config.id
    } else {
      const baseName = `Pivot – ${config.rows.join(', ')}`
      outputSheet = baseName
      let n = 2
      while (existing.includes(outputSheet)) outputSheet = `${baseName} ${n++}`
      _madeFrom.set(outputSheet, currentSheet.value)
      cells.addSheet(outputSheet)
      await cells.idle()
      syncNames()
      id = pivot.add({ ...config, outputSheet })
    }
    switchSheet(outputSheet)
    await _applyPivotOutput(pivot.get(id))
    repopulateGrid()
    history.push()
    isDirty.value = true
  }

  function getPivotAt(sel, sheetName) {
    const hit = pivot
      .list()
      .find((p) => p.outputSheet === sheetName && _rectIntersects(p._extent, sel))
    if (!hit) return null
    return {
      sourceSheet: hit.sourceSheet,
      sourceRange: hit.sourceRange,
      hasHeader: hit.hasHeader,
      rows: [...(hit.rows || [])],
      cols: [...(hit.cols || [])],
      values: (hit.values || []).map((v) => ({ ...v })),
    }
  }

  async function createPastedPivot(blob, anchorId, outputSheet) {
    const anch = parseCellId(anchorId)
    if (!anch) return
    const id = pivot.add({ ...blob, outputSheet, anchorRow: anch.row, anchorCol: anch.col })
    await _applyPivotOutput(pivot.get(id))
    repopulateGrid()
  }

  return {
    pivotDialogOpen,
    pivotInitialRange,
    pivotEditId,
    pivotEditConfig,
    pivotVersion,
    pivotBuilding,
    activePivotConfig,
    pivotFabStyle,
    pivotHighlightStyle,
    pivotBannerMenuOptions,
    isPivotSheet,
    openPivotDialog,
    onPivotEdit,
    onPivotRefresh,
    onPivotDelete,
    onPivotConfirm,
    recomputePivotsForSheet,
    drillDownAt,
    getPivotAt,
    createPastedPivot,
    returnTabFor,
  }
}
