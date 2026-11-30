import { computed, nextTick, reactive, watch } from 'vue'

import { formatsAfterSort } from '../../engine/sortFilter.js'
import { numFmtFromEngine } from '../../engine/xlsx-io.js'
import { parseCellId } from '../../utils/cells.js'

const FILTER_PANEL_W = 286
function clampFilterLeft(left, wrapWidth) {
  const GAP = 6
  const maxLeft = wrapWidth - FILTER_PANEL_W - GAP
  return Math.max(GAP, Math.min(left, maxLeft))
}

export function useSortFilter({
  sortFilter,
  currentSheet,
  activeCell,
  renderVersion,
  gridWrapRef,
  history,
  getGrid,
  readRect,
  rectBlocked,
  pushEditOp,
  repopulateGrid,
  applyHiddenRows,
  markDirty,
  formats,
  captureFormatsRange,
  readEngineFormats,
  resetEngineFormats,
  sheetExtent,
  sortDialog,
}) {
  const filterPanel = reactive({
    open: false,
    col: 0,
    allValues: [],
    spec: null,
    seq: 0,
  })

  const showSortFilter = computed({
    get() {
      void renderVersion.value
      return sortFilter.hasFilter(currentSheet.value)
    },
    set(v) {
      if (v) _createFilterOnSelection().catch((e) => console.error('[sheets] filter failed', e))
      else _removeFilter()
    },
  })

  watch(showSortFilter, () => {
    getGrid()?.render?.()
  })

  const filterConfig = computed(() => {
    void renderVersion.value
    return sortFilter.getFilterConfig(currentSheet.value)
  })
  const filterRange = computed(() => {
    void renderVersion.value
    return sortFilter.getRange(currentSheet.value)
  })

  const visibleFilterCols = computed(() => {
    void renderVersion.value
    const grid = getGrid()
    if (!grid || !filterRange.value) return []
    const { r0, c0, c1 } = filterRange.value
    const rowRect = grid.getRowRect(r0)
    const rects = grid.getColumnHeaderRects().filter(({ c }) => c >= c0 && c <= c1)
    const BTN = 16
    return rects.map(({ c, x, width }) => ({
      col: c,
      style: {
        left: x + width - BTN - 3 + 'px',
        top: rowRect.y + (rowRect.height - BTN) / 2 + 'px',
        width: BTN + 'px',
        height: BTN + 'px',
      },
    }))
  })

  const filterPanelStyle = computed(() => {
    void renderVersion.value
    const grid = getGrid()
    if (!filterPanel.open || !grid || !filterRange.value)
      return {
        display: 'none',
      }
    const { r0 } = filterRange.value
    const colRect = grid.getColumnHeaderRects().find(({ c }) => c === filterPanel.col)
    const rowRect = grid.getRowRect(r0)
    if (!colRect || !rowRect)
      return {
        display: 'none',
      }
    const BTN = 16
    const wrapW = gridWrapRef.value?.getBoundingClientRect().width ?? Infinity
    return {
      top: rowRect.y + rowRect.height + 2 + 'px',
      left: clampFilterLeft(colRect.x + colRect.width - BTN - 3, wrapW) + 'px',
    }
  })

  watch(
    () => (showSortFilter.value && filterRange.value ? { ...filterRange.value } : null),
    (range) => getGrid()?.setFilterRange?.(range ?? null),
    { immediate: true },
  )

  async function detectContiguousBlock(r, c) {
    const sn = currentSheet.value
    for (let rows = 1000, cols = 26; ; rows *= 8, cols *= 8) {
      const win = {
        r0: Math.max(0, r - rows),
        c0: Math.max(0, c - cols),
        r1: r + rows,
        c1: c + cols,
      }
      const { inputs } = await readRect(sn, win)
      const hasVal = (rr, cc) =>
        rr >= win.r0 &&
        cc >= win.c0 &&
        rr <= win.r1 &&
        cc <= win.c1 &&
        (inputs[rr - win.r0]?.[cc - win.c0] ?? '') !== ''
      const block = _blockAround(r, c, hasVal)
      if (!block) return null
      const atEdge =
        (block.r0 === win.r0 && win.r0 > 0) ||
        block.r1 === win.r1 ||
        (block.c0 === win.c0 && win.c0 > 0) ||
        block.c1 === win.c1
      if (!atEdge || rows >= 1_000_000) return block
    }
  }

  function _blockAround(r, c, hasVal) {
    const anchorEmpty = !hasVal(r, c)
    let ar = r,
      ac = c
    if (anchorEmpty) {
      if (hasVal(r + 1, c)) ar = r + 1
      else if (hasVal(r, c + 1)) ac = c + 1
      else return null
    }
    let r0 = ar,
      r1 = ar,
      c0 = ac,
      c1 = ac
    while (r0 > 0 && hasVal(r0 - 1, ac)) r0--
    while (hasVal(r1 + 1, ac)) r1++
    while (c0 > 0 && hasVal(ar, c0 - 1)) c0--
    while (hasVal(ar, c1 + 1)) c1++
    for (let rr = r0; rr <= r1; rr++) {
      while (c0 > 0 && hasVal(rr, c0 - 1)) c0--
      while (hasVal(rr, c1 + 1)) c1++
    }
    if (anchorEmpty && r === r0 - 1 && c >= c0 && c <= c1) r0 = r
    if (anchorEmpty && c === c0 - 1 && r >= r0 && r <= r1) c0 = c
    return {
      r0,
      c0,
      r1,
      c1,
    }
  }

  async function _createFilterOnSelection() {
    const grid = getGrid()
    if (!grid) return
    const sel = grid.getSelection()
    const noDataRows = sel.r0 === sel.r1
    const range = noDataRows
      ? (await detectContiguousBlock(sel.r0, sel.c0)) || {
          r0: sel.r0,
          c0: sel.c0,
          r1: sel.r0,
          c1: sel.c0,
        }
      : {
          r0: sel.r0,
          c0: sel.c0,
          r1: sel.r1,
          c1: sel.c1,
        }
    sortFilter.setRange(range, currentSheet.value)
    filterPanel.open = false
    applyHiddenRows()
    getGrid()?.render?.()
    history.push()
    markDirty()
  }
  function _removeFilter() {
    sortFilter.clearRange(currentSheet.value)
    filterPanel.open = false
    applyHiddenRows()
    getGrid()?.render?.()
    history.push()
    markDirty()
  }

  async function openFilterPanel(colIdx) {
    const sn = currentSheet.value
    await sortFilter.refresh(sn)
    const cfg = sortFilter.getFilterConfig(sn)
    filterPanel.col = colIdx
    filterPanel.allValues = sortFilter.getColumnValues(colIdx, sn)
    filterPanel.spec = cfg[colIdx] || null
    filterPanel.seq++
    filterPanel.open = true
  }

  async function openQuickFilterForActive() {
    const id = activeCell.value
    const p = parseCellId(id)
    if (!p) return
    if (!sortFilter.hasFilter(currentSheet.value)) await _createFilterOnSelection()
    nextTick(() => {
      const range = sortFilter.getRange(currentSheet.value)
      if (!range || p.col < range.c0 || p.col > range.c1) return
      const grid = getGrid()
      const rects = grid?.getColumnHeaderRects?.() || []
      const colRect = rects.find((r) => r.c === p.col)
      const rowRect = grid?.getRowRect?.(range.r0)
      if (!colRect || !rowRect) return
      openFilterPanel(p.col)
    })
  }

  function applyFilter(spec) {
    const sn = currentSheet.value
    if (spec) sortFilter.setFilter(filterPanel.col, spec, sn)
    else sortFilter.clearFilter(filterPanel.col, sn)
    filterPanel.open = false
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
  }
  function clearFilterCol() {
    sortFilter.clearFilter(filterPanel.col, currentSheet.value)
    filterPanel.open = false
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
  }
  async function doSort(colIdx, dir) {
    const sn = currentSheet.value
    const range = sortFilter.getRange(sn)
    if (range && rectBlocked(range, sn)) return
    filterPanel.open = false
    const rect = range && { r0: range.r0 + 1, c0: range.c0, r1: range.r1, c1: range.c1 }
    await _sortWithFormats(sn, rect, () => sortFilter.sort(colIdx, dir, sn))
    applyHiddenRows()
  }

  async function _sortWithFormats(sn, rect, sort) {
    const moveFormats = rect && formats && captureFormatsRange && _rectCells(rect) <= 50000
    let beforeFmt = null
    let engineIds = []
    if (moveFormats) {
      const engineFmts = (await readEngineFormats?.(rect, sn)) ?? {}
      engineIds = Object.keys(engineFmts)
      for (const id of engineIds) {
        const ours = numFmtFromEngine(engineFmts[id], { dates: true })
        if (ours && !formats.get(id, sn).numberFormat)
          formats.applyToRange([id], { numberFormat: ours }, sn)
      }
      beforeFmt = captureFormatsRange(rect, sn)
    }
    const sorted = await sort()
    if (!sorted) return
    let extra = {}
    if (beforeFmt) {
      const moved = formatsAfterSort(sorted.order, sorted.rect, beforeFmt)
      for (const [id, fmt] of Object.entries(moved)) {
        formats.clear(id, sn)
        if (fmt) formats.set(id, fmt, sn)
      }
      if (engineIds.length) resetEngineFormats?.(engineIds, sn)
      extra = { beforeFormats: beforeFmt, afterFormats: captureFormatsRange(sorted.rect, sn) }
    }
    pushEditOp(sn, sorted.before, sorted.after, 'Sort', extra)
  }
  function _rectCells(rect) {
    return (rect.r1 - rect.r0 + 1) * (rect.c1 - rect.c0 + 1)
  }

  async function sortRange(dir, col = null) {
    const target = await _sortTarget(col)
    if (!target) return
    const rows = target.asSelected
      ? {}
      : await sortFilter.guessSortRows(target.rect, currentSheet.value)
    await applySort({ rect: target.rect, col: target.col, dir, ...rows })
  }

  async function openSortDialog(col = null) {
    const target = await _sortTarget(col)
    if (!target) return
    const rows = await sortFilter.guessSortRows(target.rect, currentSheet.value)
    sortDialog().open({ rect: target.rect, col: target.col, ...rows })
  }

  async function applySort({ rect, col, dir, header = false, totals = false }) {
    const sn = currentSheet.value
    await _sortWithFormats(sn, rect, () =>
      sortFilter.sortRows(rect, col, dir, sn, { header, totals }),
    )
  }

  async function _sortTarget(col) {
    const grid = getGrid()
    if (!grid) return null
    const sel = grid.getSelection()
    const active = parseCellId(activeCell.value) ?? { row: sel.r0, col: sel.c0 }
    const key = col ?? Math.min(Math.max(active.col, sel.c0), sel.c1)
    const asSelected = col == null && sel.r1 > sel.r0
    const row = col == null ? active.row : await _firstFilledRow(key)
    const rect = asSelected ? sel : row != null && (await detectContiguousBlock(row, key))
    if (!rect || rectBlocked(rect, currentSheet.value)) return null
    return { rect, col: key, asSelected }
  }

  async function _firstFilledRow(c) {
    const sn = currentSheet.value
    const extent = await sheetExtent(sn)
    if (!extent) return null
    const { inputs } = await readRect(sn, { r0: 0, c0: c, r1: extent.maxRow, c1: c })
    const row = inputs.findIndex((cells) => (cells[0] ?? '') !== '')
    return row < 0 ? null : row
  }

  return {
    filterPanel,
    showSortFilter,
    filterConfig,
    visibleFilterCols,
    filterPanelStyle,
    detectContiguousBlock,
    openFilterPanel,
    openQuickFilterForActive,
    applyFilter,
    clearFilterCol,
    doSort,
    sortRange,
    openSortDialog,
    applySort,
  }
}
