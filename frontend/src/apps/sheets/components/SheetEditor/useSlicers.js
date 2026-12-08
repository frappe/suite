import { computed, ref } from 'vue'

import { COL_HEADER_H, ROW_HEADER_W } from '../../canvas/constants'
import { DEFAULT_CHART_SIZE } from '../../engine/charts.js'
import { cellId, colLabel, parseCellId } from '../../utils/cells.js'
import { placeBeside } from '../../utils/place-floating.js'

const SLICER_SIZE = { width: 220, height: 300 }

export function useSlicers({
  sortFilter,
  slicers,
  currentSheet,
  activeCell,
  contextMenu,
  history,
  getGrid,
  getGridOrigin = () => null,
  usedCellIds = () => [],
  charts = () => [],
  detectContiguousBlock,
  repopulateGrid,
  applyHiddenRows,
  markDirty,
}) {
  const slicerVersion = ref(0)
  let _slicerDrag = null

  const activeSlicers = computed(() => {
    void slicerVersion.value
    const sn = currentSheet.value
    const range = sortFilter.getRange(sn)
    const options = range ? _slicerColumnOptions(range, sn) : []
    return slicers.list(sn).map((sl) => {
      const values = sortFilter.getColumnValues(sl.col, sn)
      const spec = sortFilter.getFilterConfig(sn)[sl.col]
      const set = spec?.operator === 'inSet' ? new Set(spec.values) : null
      return {
        id: sl.id,
        col: sl.col,
        x: sl.x,
        y: sl.y,
        label: slicerLabel(sl, sn),
        options,
        rows: values.map((v) => ({
          v,
          checked: !set || set.has(v),
        })),
      }
    })
  })

  function _slicerColumnOptions(range, sn) {
    const opts = []
    for (let c = range.c0; c <= range.c1; c++) {
      const header = sortFilter.getHeader(c, sn)
      opts.push({
        label: header || colLabel(c),
        value: c,
      })
    }
    return opts
  }
  function slicerValues(sl) {
    return sortFilter.getColumnValues(sl.col, currentSheet.value)
  }
  function slicerLabel(sl, sn = currentSheet.value) {
    const range = sortFilter.getRange(sn)
    const header = range ? sortFilter.getHeader(sl.col, sn) : ''
    return header || colLabel(sl.col)
  }
  function _slicerCheckedSet(sl) {
    const spec = sortFilter.getFilterConfig(currentSheet.value)[sl.col]
    return spec?.operator === 'inSet' ? new Set(spec.values) : null
  }
  function toggleSlicerValue(sl, v) {
    const all = slicerValues(sl)
    const set = _slicerCheckedSet(sl) || new Set(all)
    if (set.has(v)) set.delete(v)
    else set.add(v)
    _applySlicerFilter(sl, set, all)
  }
  function selectAllSlicer(sl) {
    const sn = currentSheet.value
    sortFilter.clearFilter(sl.col, sn)
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
  }
  function clearSlicerValues(sl) {
    const sn = currentSheet.value
    sortFilter.setFilter(
      sl.col,
      {
        operator: 'inSet',
        values: [],
      },
      sn,
    )
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
  }
  function changeSlicerColumn(sl, value) {
    const sn = currentSheet.value
    const newCol = Number(value)
    if (Number.isNaN(newCol) || newCol === sl.col) return
    if (slicers.list(sn).some((s) => s.col === newCol && s.id !== sl.id)) return
    sortFilter.clearFilter(sl.col, sn)
    slicers.setCol(sl.id, newCol, sn)
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
  }
  function _applySlicerFilter(sl, set, all) {
    const sn = currentSheet.value
    if (set.size === all.length) sortFilter.clearFilter(sl.col, sn)
    else
      sortFilter.setFilter(
        sl.col,
        {
          operator: 'inSet',
          values: [...set],
        },
        sn,
      )
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
    slicerVersion.value++
  }
  async function insertSlicer() {
    contextMenu.open = false
    const sn = currentSheet.value
    const p = parseCellId(activeCell.value)
    const col = p ? p.col : 0
    if (slicers.list(sn).some((s) => s.col === col)) return
    if (!sortFilter.getRange(sn)) {
      const block = await detectContiguousBlock(p?.row ?? 0, col)
      if (!block) return
      sortFilter.setRange(block, sn)
    }
    const range = sortFilter.getRange(sn)
    if (!range || col < range.c0 || col > range.c1) return
    const { x, y } = _newSlicerPosition(range, slicers.list(sn).length * 28)
    slicers.add(col, x, y, sn)
    applyHiddenRows()
    getGrid()?.render?.()
    history.push()
    markDirty()
  }
  function _newSlicerPosition(range, offset) {
    const grid = getGrid()
    const origin = getGridOrigin()
    if (!grid?.getCellRect || !origin) return { x: 96 + offset, y: 96 }
    const used = new Set(usedCellIds())
    const at = placeBeside({
      source: range,
      size: SLICER_SIZE,
      cellRect: (r, c) => grid.getCellRect(r, c),
      hasValue: (r, c) => used.has(cellId(r, c)),
      view: grid.getViewportSize?.() ?? { w: Infinity, h: Infinity },
      min: { x: ROW_HEADER_W, y: COL_HEADER_H },
      avoid: _boxesOn(currentSheet.value, origin),
    })
    return { x: Math.round(origin.left + at.x), y: Math.round(origin.top + at.y) }
  }
  function _boxesOn(sn, origin) {
    const chartBoxes = charts()
      .filter((c) => c.position?.sheet === sn)
      .map(({ position: p }) => ({
        x: p.x || 0,
        y: p.y || 0,
        width: p.width || DEFAULT_CHART_SIZE.width,
        height: p.height || DEFAULT_CHART_SIZE.height,
      }))
    const slicerBoxes = slicers.list(sn).map((sl) => ({
      x: sl.x - origin.left,
      y: sl.y - origin.top,
      ...SLICER_SIZE,
    }))
    return [...chartBoxes, ...slicerBoxes]
  }
  function removeSlicer(sl) {
    const sn = currentSheet.value
    slicers.remove(sl.id, sn)
    sortFilter.clearFilter(sl.col, sn)
    repopulateGrid()
    applyHiddenRows()
    history.push()
    markDirty()
  }
  function startSlicerDrag(sl, e) {
    _slicerDrag = {
      id: sl.id,
      sx: e.clientX,
      sy: e.clientY,
      ox: sl.x,
      oy: sl.y,
    }
    window.addEventListener('mousemove', _onSlicerDrag)
    window.addEventListener('mouseup', _endSlicerDrag)
  }
  function _onSlicerDrag(e) {
    if (!_slicerDrag) return
    const { id, sx, sy, ox, oy } = _slicerDrag
    slicers.move(
      id,
      Math.max(0, ox + e.clientX - sx),
      Math.max(0, oy + e.clientY - sy),
      currentSheet.value,
    )
    slicerVersion.value++
  }
  function _endSlicerDrag() {
    if (_slicerDrag) {
      history.push()
      markDirty()
    }
    _slicerDrag = null
    window.removeEventListener('mousemove', _onSlicerDrag)
    window.removeEventListener('mouseup', _endSlicerDrag)
  }

  return {
    slicerVersion,
    activeSlicers,
    insertSlicer,
    removeSlicer,
    toggleSlicerValue,
    selectAllSlicer,
    clearSlicerValues,
    changeSlicerColumn,
    startSlicerDrag,
  }
}
