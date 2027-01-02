import { computed, ref, watch } from 'vue'

import { COL_HEADER_H, DEFAULT_COL_W, DEFAULT_ROW_H, ROW_HEADER_W } from '../../canvas/constants'
import { DEFAULT_CHART_SIZE } from '../../engine/charts.js'
import { cellId, parseCellId } from '../../utils/cells.js'
import { placeBeside } from '../../utils/place-floating.js'

/**
 * Wires the chart engine to the SheetEditor surface. Mirrors the
 * `usePivotIntegration` pattern: a reactive version counter bumped on
 * every chart mutation (via `chart.setOnChange`) drives reactivity,
 * and a small action API (`openInsert`, `onChartConfirm`, `onChartDelete`,
 * `onChartMove`, `onChartResize`, `onChartRefresh`) is returned for
 * index.vue to wire into the toolbar / overlay / dialog.
 *
 * @param {{
 *   chart:          object,                       // createChartEngine()
 *   readRange:      (sheetName: string, rect: import('../../engine/types').Rect)
 *                     => Promise<{ displays: string[][], numFmts?: string[][] }>,
 *   currentSheet:   import('vue').Ref<string>,
 *   contextMenu:    { open: boolean },
 *   history:        { push: () => void },
 *   isDirty:        { value: boolean },
 *   getGrid:        () => object | null,
 *   usedCellIds?:   () => string[],              // the open sheet's non-empty cells
 * }} opts
 */
export function useChartIntegration({
  chart,
  readRange,
  currentSheet,
  contextMenu,
  history,
  isDirty,
  getGrid,
  usedCellIds = () => [],
}) {
  const chartDialogOpen = ref(false)
  const chartInitialRange = ref('')
  const chartEditId = ref('')
  /** @type {import('vue').Ref<import('../../engine/charts').ChartConfig | null>} */
  const chartEditConfig = ref(null)
  const chartVersion = ref(0)
  const chartDataVersion = ref(0)
  const matrixVersion = ref(0)
  watch(chartDataVersion, () => matrixVersion.value++)
  const selectedChartId = ref('')

  chart.setOnChange?.(() => {
    chartVersion.value++
  })

  const charts = computed(() => {
    void chartVersion.value
    return chart.list()
  })

  function openInsert() {
    contextMenu.open = false
    const grid = getGrid()
    const sel = grid?.getSelection()
    if (sel && (sel.r0 !== sel.r1 || sel.c0 !== sel.c1)) {
      const start = _cellId(sel.r0, sel.c0)
      const end = _cellId(sel.r1, sel.c1)
      chartInitialRange.value = `${start}:${end}`
    } else {
      chartInitialRange.value = ''
    }
    chartEditId.value = ''
    chartEditConfig.value = null
    chartDialogOpen.value = true
  }

  function openEdit(id) {
    const cfg = chart.get(id)
    if (!cfg) return
    chartEditId.value = id
    chartEditConfig.value = { ...cfg }
    chartInitialRange.value = cfg.sourceRange || ''
    selectedChartId.value = ''
    chartDialogOpen.value = true
  }

  function onChartConfirm(config) {
    if (config.id) {
      chart.update(config.id, config)
    } else {
      const existing = chart.list().length
      const offset = (existing % 6) * 24
      const { x, y } = _defaultPosition(config, offset)
      chart.add({
        ...config,
        position: {
          sheet: currentSheet.value,
          x,
          y,
          width: DEFAULT_CHART_SIZE.width,
          height: DEFAULT_CHART_SIZE.height,
        },
      })
    }
    history.push()
    isDirty.value = true
  }

  function _defaultPosition(config, offset) {
    const fallback = { x: 40 + offset, y: COL_HEADER_H + 16 + offset }
    const sourceSheet = config.sourceSheet || currentSheet.value
    if (sourceSheet !== currentSheet.value || !config.sourceRange) return fallback
    const [start, end = start] = String(config.sourceRange).split(':')
    const a = parseCellId(start.trim().replace(/\$/g, ''))
    const b = parseCellId(end.trim().replace(/\$/g, ''))
    if (!a || !b) return fallback
    const r0 = Math.min(a.row, b.row),
      r1 = Math.max(a.row, b.row)
    const c0 = Math.min(a.col, b.col),
      c1 = Math.max(a.col, b.col)
    const grid = getGrid?.()
    const rect = (r, c) =>
      grid?.getCellRect?.(r, c) ?? {
        x: ROW_HEADER_W + c * DEFAULT_COL_W,
        y: COL_HEADER_H + r * DEFAULT_ROW_H,
        width: DEFAULT_COL_W,
        height: DEFAULT_ROW_H,
      }
    const view = grid?.getViewportSize?.() ?? { w: Infinity, h: Infinity }
    const used = new Set(usedCellIds())
    return placeBeside({
      source: { r0, c0, r1, c1 },
      size: DEFAULT_CHART_SIZE,
      cellRect: rect,
      hasValue: (r, c) => used.has(cellId(r, c)),
      view,
      min: { x: ROW_HEADER_W, y: COL_HEADER_H },
      offset,
    })
  }

  function onChartDelete(id) {
    if (!id) return
    if (selectedChartId.value === id) selectedChartId.value = ''
    chart.remove(id)
    history.push()
    isDirty.value = true
  }

  function onChartMove(id, { x, y }) {
    const cur = chart.get(id)
    if (!cur) return
    chart.update(id, { position: { ...cur.position, x, y } })
    isDirty.value = true
  }

  function onChartResize(id, { width, height }) {
    const cur = chart.get(id)
    if (!cur) return
    chart.update(id, { position: { ...cur.position, width, height } })
    isDirty.value = true
  }

  function onChartRefresh(_id) {
    chartDataVersion.value++
  }

  function selectChart(id) {
    selectedChartId.value = id
  }

  const _sources = new Map()
  const _EMPTY = Object.freeze({ matrix: [], numFmts: null })
  function getSource(sheetName, range) {
    if (!sheetName || !range) return _EMPTY
    const key = `${sheetName}\0${range}`
    const hit = _sources.get(key)
    const version = chartDataVersion.value
    if (hit && (hit.version === version || hit.reading)) return hit.source
    const [start, end] = range.includes(':') ? range.split(':') : [range, range]
    const a = parseCellId(start),
      b = parseCellId(end)
    if (!a || !b) return _EMPTY
    const entry = { version, source: hit?.source ?? _EMPTY, reading: true }
    _sources.set(key, entry)
    const rect = {
      r0: Math.min(a.row, b.row),
      c0: Math.min(a.col, b.col),
      r1: Math.max(a.row, b.row),
      c1: Math.max(a.col, b.col),
    }
    readRange(sheetName, rect)
      .then((read) => {
        entry.source = { matrix: read.displays, numFmts: read.numFmts ?? null }
        matrixVersion.value++
      })
      .catch((e) => console.error('[sheets] chart data read failed', e))
      .finally(() => {
        entry.reading = false
      })
    return entry.source
  }

  return {
    chartDialogOpen,
    chartInitialRange,
    chartEditId,
    chartEditConfig,
    charts,
    selectedChartId,
    chartVersion,
    chartDataVersion,
    matrixVersion,
    openInsert,
    openEdit,
    onChartConfirm,
    onChartDelete,
    onChartMove,
    onChartResize,
    onChartRefresh,
    selectChart,
    getSource,
  }
}

function _cellId(row, col) {
  let n = col + 1,
    s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s + (row + 1)
}
