import { createViewModel } from '../core/view-model.js'
import type { CellPos } from '../engine/types.js'
import { cellId, cellKey, colLabel, firstKeyAt, parseCellId } from '../utils/cells.js'
import { isWrapText } from '../utils/text-wrap.js'
import { createAutofit, type PendingWrites } from './autofit.js'
import { COL_HEADER_H, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createGridActions } from './grid-actions.js'
import { createAutocomplete } from './input/autocomplete.js'
import { resizeSpan } from './input/drag.js'
import { createEditor, type EditorFormat } from './input/editor.js'
import { createHitTester } from './input/hit-test.js'
import { createKeyboard, type Keyboard } from './input/keyboard.js'
import { createMouse, type Mouse } from './input/mouse.js'
import { createRangePicker } from './input/range-picker.js'
import { createTextSink } from './input/text-sink.js'
import { createTouchScroll } from './input/touch-scroll.js'
import { stepScroll, type StepAxis } from './input/wheel-step.js'
import { createMarchingAnts } from './marching-ants.js'
import { createOverlay } from './overlay.js'
import { cellBox, cellText } from './painters/cell-text-box.js'
import { autoAlign } from './painters/cell-text-style.js'
import { createRenderLoop } from './render-loop.js'
import { createRenderer } from './renderer.js'
import { planRowRefit } from './row-refit.js'
import { createScrollbars } from './scrollbars.js'
import { createSelection } from './selection.js'
import { watchTheme } from './theme-watch.js'
import type { Cell, CellBlock, CellValue, Grid, GridOptions, RowHeightChange } from './types.js'
import { createViewport, watchPixelRatio } from './viewport.js'

export type * from './types.js'

const isEmpty = (v: CellValue): boolean => !v && v !== 0

export function createGrid(canvas: HTMLCanvasElement, opts: GridOptions = {}): Grid {
  const cells = opts.cells ?? {}
  const host = opts.host ?? {}
  const canEdit = (): boolean => (host.canEdit ? host.canEdit() : true)
  const ctx = canvas.getContext('2d')
  canvas.setAttribute('tabindex', '0')
  const parent = canvas.parentElement
  if (!ctx || !parent)
    throw new Error('createGrid: the canvas needs a 2d context and a parent element')

  const data: { [id: string]: CellValue } = {}
  let lazy = !!opts.lazyValues && typeof cells.getDisplay === 'function'
  const getValue = (id: string): CellValue =>
    lazy && cells.getDisplay ? cells.getDisplay(id) : data[id]
  const cellIds = (): string[] =>
    lazy ? (cells.getCellIds ? cells.getCellIds() : []) : Object.keys(data)

  const vm = createViewModel()
  const geo = createGeometry(vm)
  const vp = createViewport({
    scroll: vm.scroll,
    geo,
    totalCols: () => vm.totalCols,
    totalRows: () => vm.totalRows,
    getZoom: () => vm.zoom,
    getFreeze: () => vm.freeze,
    rowHeaderW: ROW_HEADER_W,
    colHeaderH: COL_HEADER_H,
  })
  const S = createSelection({
    clamp: (r, c) => geo.clamp(r, c),
    totalRows: () => vm.totalRows,
    totalCols: () => vm.totalCols,
    state: vm.sel,
  })
  const stopWatchingRatio = watchPixelRatio(() => {
    applyCanvasSize()
    render()
  })
  const stopWatchingTheme = watchTheme(() => scheduleRender())
  const renderer = createRenderer(ctx, geo)
  const overlay = createOverlay(parent)
  const scrollbars = createScrollbars(parent, { getModel: () => vp.scrollModel(), scrollTo })
  const ants = createMarchingAnts(() => render())
  const fit = createAutofit(
    {
      ctx,
      colWidth: (c) => geo.cw(c),
      cellIds,
      valueAt: getValue,
      formatAt: (id) => cells.getStyle?.(id) || {},
    },
    () => vm.defaultRowHeight,
  )
  const act = createGridActions({
    vm,
    geo,
    vp,
    sel: S,
    cells,
    host,
    getValue,
    cellIds,
    render: () => render(),
  })

  let mouse: Mouse | null = null
  let keys: Keyboard | null = null
  const resizedCols = new Set<number>()

  const pick = createRangePicker({
    activeElement: () => document.activeElement,
    editorElement: overlay.el,
    editingCell: () => S.anchor,
    crossSheetName: act.crossSheetName,
    colLabel,
    totalRows: () => vm.totalRows,
    totalCols: () => vm.totalCols,
    skipHiddenRow: act.skipHiddenRow,
    skipHiddenCol: act.skipHiddenCol,
    resolveMaster: act.resolveMaster,
    jumpEdge: act.jumpEdge,
    scrollIntoView: (r, c) => {
      vp.ensureVisible(r, c)
      editor.reposition()
    },
    render: () => render(),
  })
  act.onMove(() => pick.dismissHighlight())
  const ac = createAutocomplete({
    parent,
    input: overlay.el,
    picker: pick,
    activeCell: () => S.anchor,
    displayAt: (r, c) => {
      const v = getValue(cellId(r, c))
      return v == null ? undefined : String(v)
    },
    sheetNames: () => host.getSheetNames?.() || [],
    crossSheetName: act.crossSheetName,
    onInput: (v) => host.onInput?.(act.activeId(), v),
    render: () => render(),
  })
  function formatAt(r: number, c: number): EditorFormat {
    const id = cellId(r, c)
    const val = getValue(id) ?? ''
    const style = cells.getStyle?.(id) || {}
    const { fmt, drawnAlign, iconInset, rightInset } = cellText(
      id,
      String(val),
      style,
      cells.getCondFormat?.(id, val),
      cells,
    )
    return { ...fmt, drawnAlign, iconInset, rightInset }
  }
  const editor = createEditor({
    overlay,
    picker: pick,
    autocomplete: ac,
    activeCell: () => S.anchor,
    selectMaster: act.selectMaster,
    cellRect: (r, c) => cellBox(r, c, cells.getMergeInfo?.(cellId(r, c)), geo),
    formatAt,
    getZoom: () => vm.zoom,
    canEdit,
    isCellEditable: (r, c) => !cells.isCellEditable || cells.isCellEditable(r, c),
    onBlockedEdit: () => host.onBlockedEdit?.(),
    cellEditPlace: (next, held) => host.cellEditPlace?.(next, held) ?? null,
    collapseSelection: () => {
      S.head = { r: S.anchor.r, c: S.anchor.c }
    },
    ensureVisible: (r, c) => vp.ensureVisible(r, c),
    onInput: (v) => host.onInput?.(act.activeId(), v),
    onCommit: (v, isTypedOver) => host.onCommit?.(act.activeId(), v, isTypedOver),
    hasFinalValue: (r, c) => !lazy || (cells.hasFinalValue?.(cellId(r, c)) ?? true),
    onCancel: () => host.onCancel?.(act.activeId()),
    leave: (move) => keys?.afterEdit(move),
    focusGrid: () => canvas.focus(),
    render: () => render(),
  })
  const sink = createTextSink({
    parent,
    canvas,
    activeRect: () => {
      const { r, c } = S.anchor
      const z = vm.zoom
      return { x: geo.colX(c) * z, y: geo.rowY(r) * z, w: geo.cw(c) * z, h: geo.rh(r) * z }
    },
    activeFormat: () => formatAt(S.anchor.r, S.anchor.c),
    getZoom: () => vm.zoom,
    canEdit,
    onText: (text) => editor.open(text),
  })
  const hits = createHitTester({
    geo,
    getZoom: () => vm.zoom,
    fillCorner: () => {
      if (editor.isOpen()) return null
      let { r1, c1 } = S.range()
      const m = cells.getMergeInfo?.(cellId(r1, c1))
      if (m) {
        r1 += m.rowSpan - 1
        c1 += m.colSpan - 1
      }
      return { r: r1, c: c1 }
    },
  })

  let filterRect: CellBlock | null = null
  let diffCells: { [sheet: string]: { [id: string]: boolean } } | null = null
  let diffSheet: string | null = null
  const diffFor = (id: string): boolean => !!(diffCells && diffSheet && diffCells[diffSheet]?.[id])

  const loop = createRenderLoop(() => {
    const drag = mouse?.colDrag()
    const rowDrag = mouse?.rowDrag()
    renderer.render({
      cssW: vp.cssW,
      cssH: vp.cssH,
      sheetRight: vp.sheetRight,
      sheetBottom: vp.sheetBottom,
      getValue,
      cells,
      sel: S.anchor,
      selEnd: S.head,
      selMode: S.mode,
      editing: editor.isOpen(),
      canEdit: canEdit(),
      dragging: mouse?.selecting() ?? false,
      freeze: vm.freeze,
      getDiffFor: diffCells ? diffFor : null,
      marchAnts: ants.rect,
      marchPhase: ants.phase,
      pickerRect: pick.rect,
      filterRect,
      colDrag: drag && drag.moved ? drag : null,
      rowDrag: rowDrag && rowDrag.moved ? rowDrag : null,
      fillPreview: mouse?.fillTarget() ?? null,
      zoom: vm.zoom,
    })
    scrollbars.layout()
  })
  loop.onRender(() => editor.afterRender())
  function render(): void {
    loop.render()
  }
  function scheduleRender(): void {
    loop.scheduleRender()
  }

  function scrollTo(x: number, y: number): void {
    vp.scrollTo(x, y)
    editor.reposition()
    render()
  }

  function scrollBy(dx: number, dy: number): void {
    scrollTo(vm.scroll.x + dx, vm.scroll.y + dy)
  }

  const rowAxis: StepAxis = {
    get first() {
      return vm.freeze.rows || 0
    },
    get last() {
      return vm.totalRows - 1
    },
    edge: (r) => geo.rowY(r) - COL_HEADER_H - geo.frozenH() + vm.scroll.y,
    size: (r) => geo.rh(r),
  }
  const colAxis: StepAxis = {
    get first() {
      return vm.freeze.cols || 0
    },
    get last() {
      return vm.totalCols - 1
    },
    edge: (c) => geo.colX(c) - ROW_HEADER_W - geo.frozenW() + vm.scroll.x,
    size: (c) => geo.cw(c),
  }

  function wheelStep(cols: number, rows: number): void {
    scrollTo(stepScroll(colAxis, vm.scroll.x, cols), stepScroll(rowAxis, vm.scroll.y, rows))
  }

  function applyCanvasSize(): void {
    const size = vp.layout()
    canvas.width = size.backingW
    canvas.height = size.backingH
    canvas.style.width = size.styleW + 'px'
    canvas.style.height = size.styleH + 'px'
    editor.reposition()
  }

  function keepSelectionOnSheet(): boolean {
    const last = { r: vm.totalRows - 1, c: vm.totalCols - 1 }
    const isGone = (p: Cell) => p.r > last.r || p.c > last.c
    const onSheet = (p: Cell): Cell => ({ r: Math.min(p.r, last.r), c: Math.min(p.c, last.c) })
    if (!isGone(S.anchor) && !isGone(S.head)) return false
    if (isGone(S.anchor) && isGone(S.head)) {
      const { r, c } = onSheet(S.anchor)
      S.moveTo(r, c)
    } else {
      S.anchor = onSheet(S.anchor)
      S.head = onSheet(S.head)
    }
    return true
  }

  function isWhollyShown(r: number, c: number): boolean {
    const [x, y] = [geo.colX(c), geo.rowY(r)]
    const left = ROW_HEADER_W + (c < vm.freeze.cols ? 0 : geo.frozenW())
    const top = COL_HEADER_H + (r < vm.freeze.rows ? 0 : geo.frozenH())
    return x >= left && y >= top && x + geo.cw(c) <= vp.cssW && y + geo.rh(r) <= vp.cssH
  }

  function relayout(now = true): void {
    applyCanvasSize()
    if (now) render()
    else scheduleRender()
  }

  mouse = createMouse({
    canvas,
    geo,
    hits,
    picker: pick,
    editor,
    sel: S,
    host,
    getZoom: () => vm.zoom,
    totalRows: () => vm.totalRows,
    totalCols: () => vm.totalCols,
    canEdit,
    moveSel: act.moveSel,
    extendSel: act.extendSel,
    resetTabAnchor: () => keys?.resetTabAnchor(),
    resolveMaster: act.resolveMaster,
    crossSheetName: act.crossSheetName,
    editValue: act.editValue,
    hyperlinkAt: (r, c) => cells.getStyle?.(cellId(r, c))?.hyperlink,
    validationAt: (r, c) => cells.getValidation?.(cellId(r, c)),
    hasValue: act.hasValue,
    colWidth: (c) => vm.colWidth(c),
    rowHeight: (r) => vm.rowHeight(r),
    setColWidths: (cols, w) => {
      for (const c of cols) {
        vm.setColWidth(c, w)
        resizedCols.add(c)
      }
      applyCanvasSize()
    },
    setRowHeights: (rows, h) => {
      for (const r of rows) {
        vm.setRowHeight(r, h)
        vm.setRowManual(r, true)
      }
      applyCanvasSize()
    },
    onResizeEnd: () => {
      refitForCols(resizedCols)
      resizedCols.clear()
    },
    autoFitCol,
    autoFitRow,
    scrollBy,
    wheelStep,
    reveal: (r, c) => vp.ensureVisible(r, c),
    render: () => render(),
  })
  const touch = createTouchScroll({ canvas, getZoom: () => vm.zoom, scrollBy })

  keys = createKeyboard({
    canvas,
    editorElement: overlay.el,
    picker: pick,
    editor,
    sel: S,
    host,
    totalRows: () => vm.totalRows,
    totalCols: () => vm.totalCols,
    canEdit,
    rangeEditable: act.rangeEditable,
    moveSel: act.moveSel,
    stepSel: act.stepSel,
    moveFrom: act.moveFrom,
    extendSel: act.extendSel,
    setSelRange: act.setSelRange,
    jumpEdge: act.jumpEdge,
    lastUsedCell: act.lastUsedCell,
    hasValue: act.hasValue,
    hyperlinkAt: (r, c) => cells.getStyle?.(cellId(r, c))?.hyperlink,
    skipHiddenRow: act.skipHiddenRow,
    skipHiddenCol: act.skipHiddenCol,
    pageRows: () => {
      const top = geo.firstVisRow()
      return Math.max(1, geo.lastVisRow(top, vp.cssH) - top)
    },
    reveal: (r, c) => vp.ensureVisible(r, c),
    onMac: () => opts.onMac?.() ?? false,
    editValue: act.editValue,
    forgetCells: (ids) => {
      for (const id of ids) delete data[id]
    },
    render: () => render(),
  })

  const pendingRefits = new Set<{ moved: number }>()
  let historyHolds = 0
  let onHistorySettled: (() => void)[] = []
  function historySettled(): Promise<void> {
    if (!historyHolds) return Promise.resolve()
    return new Promise<void>((settle) => onHistorySettled.push(settle)).then(historySettled)
  }
  async function readShown(ids: string[]): Promise<((id: string) => CellValue) | null> {
    const shown = cells.readDisplays ? await cells.readDisplays(ids) : new Map<string, CellValue>()
    return shown && ((id) => shown.get(id) ?? getValue(id))
  }
  function linesWithData(axis: 'row' | 'col', lo: number, hi: number): Set<number> {
    const lines = new Set<number>()
    for (const id of cellIds()) {
      const p = parseCellId(id)
      if (!p) continue
      const [along, across] = axis === 'row' ? [p.row, p.col] : [p.col, p.row]
      if (along >= lo && along <= hi) lines.add(across)
    }
    return lines
  }
  async function autoFitCol(c: number, last = c, { dataInSelection = false } = {}): Promise<void> {
    const range = S.range()
    const inBlock = S.mode === 'col' && c >= range.c0 && c <= range.c1
    const [lo, hi] =
      last > c
        ? [c, last]
        : resizeSpan(c, inBlock, S.mode === 'all', range.c0, range.c1, vm.totalCols)
    const ofRows =
      dataInSelection && S.mode === 'row' ? linesWithData('row', range.r0, range.r1) : null
    const fits = ofRows
      ? (col: number) => col === c || ofRows.has(col)
      : (col: number) => col >= lo && col <= hi
    const shownAt = await readShown(cellIds().filter((id) => fits(parseCellId(id)?.col ?? -1)))
    if (!shownAt) return
    const widths = fit.fitColWidths(fits, shownAt)
    for (const [col, w] of widths) vm.setColWidth(col, w)
    refitForCols(new Set(widths.keys()))
    relayout()
  }
  async function autoFitRow(r: number, last = r, { dataInSelection = false } = {}): Promise<void> {
    const range = S.range()
    const inBlock = S.mode === 'row' && r >= range.r0 && r <= range.r1
    const [lo, hi] =
      last > r
        ? [r, last]
        : resizeSpan(r, inBlock, S.mode === 'all', range.r0, range.r1, vm.totalRows)
    const ofCols =
      dataInSelection && S.mode === 'col' ? linesWithData('col', range.c0, range.c1) : null
    const fits = ofCols
      ? (row: number) => row === r || ofCols.has(row)
      : (row: number) => row >= lo && row <= hi
    const shownAt = await readShown(cellIds().filter((id) => fits(parseCellId(id)?.row ?? -1)))
    if (!shownAt) return
    const measured = fit.measureRows(fits, {}, shownAt)
    const sized = [...Object.keys(vm.rowH).map(Number), ...vm.manualRows].filter(fits)
    for (const row of new Set([r, ...measured.keys(), ...sized])) {
      vm.setRowManual(row, false)
      vm.setRowHeight(row, measured.get(row)?.height ?? vm.defaultRowHeight)
    }
    relayout()
  }

  let viewRestores = 0
  let wholeFits = 0
  const isUnsized = (r: number) => !(r in vm.rowH) && !vm.manualRows.has(r)
  const isAutoSized = (r: number) => r in vm.rowH && !vm.manualRows.has(r)
  const followsContent = (r: number) => !vm.manualRows.has(r)
  const isWrapped = (id: string) => isWrapText(cells.getStyle?.(id) || {})
  function rowsOfChangedCells(changedCells: readonly CellPos[]) {
    const rows = new Set<number>()
    for (const { row, col } of changedCells)
      if (row in vm.fitRowH || (followsContent(row) && isWrapped(cellId(row, col)))) rows.add(row)
    if (!rows.size) return { rows, ids: [] }
    if (!(lazy && cells.getUsedKeys)) {
      const ids = [...rows].flatMap((r) =>
        Array.from({ length: vm.totalCols }, (_, c) => cellId(r, c)),
      )
      return { rows, ids }
    }
    const ids = new Set(idsInRows(rows))
    for (const { row, col } of changedCells) if (rows.has(row)) ids.add(cellId(row, col))
    return { rows, ids: [...ids] }
  }
  function rowsWithWrappedText() {
    const rows = new Set<number>()
    for (const id of cellIds()) {
      const r = parseCellId(id)?.row ?? -1
      if (followsContent(r) && isWrapped(id)) rows.add(r)
    }
    for (const k of Object.keys(vm.fitRowH)) rows.add(Number(k))
    const ids = rows.size ? cellIds().filter((id) => rows.has(parseCellId(id)?.row ?? -1)) : []
    return { rows, ids }
  }
  function idsInRows(rows: ReadonlySet<number>): string[] {
    const keys = lazy ? cells.getUsedKeys?.() : undefined
    if (!keys) return cellIds().filter((id) => rows.has(parseCellId(id)?.row ?? -1))
    const ids: string[] = []
    for (const r of rows) {
      const [lo, hi] = [cellKey(r, 0), cellKey(r + 1, 0)]
      for (let i = firstKeyAt(keys, lo); i < keys.length && keys[i]! < hi; i++)
        ids.push(cellId(r, keys[i]! - lo))
    }
    return ids
  }
  function refitWhere(
    match: (r: number) => boolean,
    writes?: PendingWrites,
    valueAt?: (id: string) => CellValue,
    ids?: Iterable<string>,
  ): RowHeightChange | null {
    const measured = fit.measureRows(match, writes, valueAt, ids)
    let unfitted = false
    for (const k of Object.keys(vm.fitRowH)) {
      const r = Number(k)
      if (!match(r) || (measured.get(r)?.tall && !isAutoSized(r))) continue
      vm.setRowFit(r, null)
      unfitted = true
    }
    if (unfitted) relayout()
    const rows = new Set(measured.keys())
    for (const k of Object.keys(vm.rowH)) if (match(Number(k))) rows.add(Number(k))
    const change = planRowRefit(rows, measured, vm, vm.defaultRowHeight)
    if (!change) return null
    for (const [r, h] of Object.entries(change.after)) {
      vm.setRowFit(Number(r), null)
      vm.setRowHeight(Number(r), h)
    }
    relayout()
    return change
  }
  async function fitWrappedRows(changedCells?: readonly CellPos[]): Promise<boolean> {
    const { rows, ids } = changedCells ? rowsOfChangedCells(changedCells) : rowsWithWrappedText()
    if (!changedCells) wholeFits++
    if (!rows.size) return false
    const before = { restores: viewRestores, wholeFits }
    const shownAt = await readShown(ids).catch(() => null)
    const isStale = viewRestores !== before.restores || wholeFits !== before.wholeFits
    if (!shownAt || isStale) return false
    const measured = fit.measureRows((r) => rows.has(r), undefined, shownAt, ids)
    let changed = false
    for (const r of rows) {
      const m = measured.get(r)
      const h = fitFor(r, m)
      if ((vm.fitRowH[r] ?? null) === h) continue
      vm.setRowFit(r, h)
      changed = true
    }
    if (changed) relayout(false)
    return changed
  }
  function fitFor(r: number, m: { height: number; tall: boolean } | undefined): number | null {
    const tall = m?.tall && m.height > vm.defaultRowHeight ? m.height : null
    if (isUnsized(r)) return tall
    if (!isAutoSized(r)) return null
    const h = tall ?? vm.defaultRowHeight
    return h === vm.rowH[r] ? null : h
  }
  function refitForCols(cols: ReadonlySet<number>): void {
    const rows = new Set(fit.wrappedRows(cols))
    if (rows.size) refitWhere((r) => rows.has(r))
  }

  function store(id: string, value: CellValue): void {
    if (lazy) return
    if (isEmpty(value)) delete data[id]
    else data[id] = value
  }

  return {
    resize(w, h) {
      const { r, c } = S.anchor
      const wasShown = isWhollyShown(r, c)
      vp.setViewportSize(w, h)
      applyCanvasSize()
      if (wasShown) {
        vp.ensureVisible(r, c)
        editor.reposition()
      }
      render()
    },
    render,
    scheduleRender,
    setCell(id, value) {
      store(id, value)
      scheduleRender()
    },
    batchSetCells(map) {
      for (const [id, value] of Object.entries(map)) store(id, value)
      scheduleRender()
    },
    clearAll({ keepEdit = false } = {}) {
      if (!keepEdit) editor.releaseOverlay()
      for (const k of Object.keys(data)) delete data[k]
      render()
    },
    getCell: (id) => getValue(id) ?? '',
    getActiveCell: act.activeId,
    getDrawnAlign(id) {
      if (!parseCellId(id)) return 'left'
      return (
        cells.getStyle?.(id)?.align || autoAlign(String(getValue(id) ?? ''), cells.isNumber?.(id))
      )
    },
    isEditingFormula: () => editor.isOpen() && editor.value().startsWith('='),
    isEditing: () => editor.isOpen(),
    editorElement: overlay.el,
    refreshEditor: () => editor.reposition(),
    retype: (text) => editor.retype(text),
    enterText(text) {
      editor.open(text)
      editor.commit(false)
      canvas.focus()
    },
    getSelection: () => S.range(),
    setSelection(range) {
      act.setSelRange(range)
      editor.reposition()
    },
    getPreMousedownSel: () => mouse?.preMousedownSel() ?? null,
    moveTo: act.moveSel,
    reveal(r, c) {
      vp.ensureVisible(r, c)
      editor.reposition()
      render()
    },
    openAt(topLeft, active) {
      const { r0, c0, r1, c1 } = S.range()
      if (editor.isOpen() || vm.scroll.x || vm.scroll.y || r0 || c0 || r1 || c1) return
      vp.scrollToTopLeft(topLeft.r, topLeft.c)
      if (active && vp.shows(active.r, active.c)) act.moveSel(active.r, active.c)
      editor.reposition()
      render()
    },
    getVisible() {
      const r0 = geo.firstVisRow()
      const c0 = geo.firstVisCol()
      const r1 = Math.max(r0, geo.lastVisRow(r0, vp.cssH) - 1)
      const c1 = Math.max(c0, geo.lastVisCol(c0, vp.cssW) - 1)
      return { r0, c0, r1, c1 }
    },
    showTopLeft(r, c) {
      vp.scrollToTopLeft(r, c)
      editor.reposition()
      render()
    },

    getColWidth: (c) => vm.colWidth(c),
    setColWidth(c, w) {
      vm.setColWidth(c, w)
      relayout(false)
    },
    getRowHeight: (r) => vm.rowHeight(r),
    setRowHeight(r, h) {
      vm.setRowHeight(r, h)
      relayout(false)
    },
    shiftRowHeights(at, delta) {
      vm.shiftRows(at, delta)
      applyCanvasSize()
    },
    shiftColWidths(at, delta) {
      vm.shiftCols(at, delta)
      applyCanvasSize()
    },
    remapColsMeta(map) {
      vm.remapCols(map)
      applyCanvasSize()
    },
    remapRowsMeta(map) {
      vm.remapRows(map)
      applyCanvasSize()
    },
    getHitRegion(ex, ey) {
      const rect = canvas.getBoundingClientRect()
      return {
        headerCol: geo.hitTestColHeader(ex, ey, rect),
        headerRow: geo.hitTestRowHeader(ex, ey, rect),
        cell: geo.hitTest(ex, ey, rect),
      }
    },

    setFreeze(rows, cols) {
      vm.setFreeze(rows, cols)
      vp.clampScroll()
      editor.reposition()
      render()
    },
    setHiddenRows(rows) {
      vm.setHiddenRows(rows)
      relayout(false)
    },
    setHiddenCols(cols) {
      vm.setHiddenCols(cols)
      relayout(false)
    },
    setFilterHiddenRows(rows) {
      vm.setFilterHiddenRows(rows)
      scheduleRender()
    },
    getHiddenRows: () => new Set(vm.hiddenRows),
    getHiddenCols: () => new Set(vm.hiddenCols),

    getColumnHeaderRects() {
      const z = vm.zoom
      const rects: { c: number; x: number; width: number }[] = []
      const add = (c: number): void => {
        rects.push({ c, x: geo.colX(c) * z, width: geo.cw(c) * z })
      }
      for (let c = 0; c < vm.freeze.cols; c++) add(c)
      const c0 = geo.firstVisCol()
      const c1 = geo.lastVisCol(c0, vp.cssW)
      for (let c = c0; c <= c1; c++) add(c)
      return rects
    },
    getRow0Rect: () => ({ y: geo.rowY(0) * vm.zoom, height: geo.rh(0) * vm.zoom }),
    getRowRect: (r) => ({ y: geo.rowY(r) * vm.zoom, height: geo.rh(r) * vm.zoom }),
    getCellRect: (r, c) => {
      const z = vm.zoom
      return { x: geo.colX(c) * z, y: geo.rowY(r) * z, width: geo.cw(c) * z, height: geo.rh(r) * z }
    },
    getViewportSize: () => ({ w: vp.viewportW, h: vp.viewportH }),
    onRender: loop.onRender,

    setMarchingAnts: (rect) => ants.set(rect),
    setFilterRange(rect) {
      const same = (a: CellBlock | null, b: CellBlock | null) =>
        a === b || (!!a && !!b && a.r0 === b.r0 && a.c0 === b.c0 && a.r1 === b.r1 && a.c1 === b.c1)
      if (same(filterRect, rect)) return
      filterRect = rect
      scheduleRender()
    },
    setDiffOverlay(bySheet) {
      diffCells = bySheet || null
      scheduleRender()
    },
    setActiveDiffSheet(sheet) {
      diffSheet = sheet
      scheduleRender()
    },

    autoFitCol,
    autoFitRow,
    async refitRows(r0, r1) {
      const history = { moved: 0 }
      const inRows = (r: number) => r >= r0 && r <= r1
      const ids = cellIds().filter((id) => inRows(parseCellId(id)?.row ?? -1))
      const was = new Map(ids.map((id) => [id, getValue(id)]))
      pendingRefits.add(history)
      const shownAt = await readShown(ids).catch(() => null)
      await historySettled()
      pendingRefits.delete(history)
      if (!shownAt || history.moved) return
      const now = (id: string) =>
        was.has(id) && getValue(id) === was.get(id) ? shownAt(id) : getValue(id)
      refitWhere(inRows, undefined, now)
    },
    fitWrappedRows,
    holdRefits() {
      historyHolds++
      const waiting = [...pendingRefits]
      let released = false
      return (step) => {
        if (released) return
        released = true
        const moved = step === 'undo' ? -1 : step === 'redo' ? 1 : 0
        for (const history of waiting) history.moved += moved
        if (--historyHolds) return
        const settled = onHistorySettled
        onHistorySettled = []
        for (const settle of settled) settle()
      }
    },
    refitRowsFor(writes) {
      const rows = new Set<number>()
      for (const id of Object.keys(writes)) {
        const p = parseCellId(id)
        if (p) rows.add(p.row)
      }
      return rows.size ? refitWhere((r) => rows.has(r), writes, undefined, idsInRows(rows)) : null
    },

    expandRows(by = 1000) {
      vm.setTotalRows(vm.totalRows + by)
      relayout()
    },
    expandCols(by = 1) {
      vm.setTotalCols(vm.totalCols + by)
      relayout()
    },
    getTotalRows: () => vm.totalRows,
    getTotalCols: () => vm.totalCols,
    isNearBottom(threshold = 10) {
      const r0 = geo.firstVisRow()
      return geo.lastVisRow(r0, vp.cssH) >= vm.totalRows - 1 - threshold
    },
    setZoom(z) {
      vm.setZoom(z)
      relayout()
    },
    getZoom: () => vm.zoom,

    viewSnapshot: () => vm.serialize(),
    viewRestore(snap, opts = {}) {
      if (!snap) return
      if (!opts.keepFits) viewRestores++
      const before = { rows: vm.totalRows, cols: vm.totalCols }
      vm.restore(snap, { keepFits: !!opts.keepFits, keepFilter: !!opts.keepFilter })
      const hasShrunk = vm.totalRows < before.rows || vm.totalCols < before.cols
      const isMoved = !!opts.sameSheet && hasShrunk && keepSelectionOnSheet()
      relayout(false)
      if (isMoved) host.onSelect?.(act.activeId())
    },
    setLazyValues(on) {
      lazy = !!on && typeof cells.getDisplay === 'function'
      render()
    },
    isLazyValues: () => lazy,
    destroy() {
      editor.dispose()
      overlay.remove()
      sink.destroy()
      scrollbars.destroy()
      ac.remove()
      loop.cancel()
      stopWatchingRatio()
      stopWatchingTheme()
      ants.cancel()
      mouse?.destroy()
      touch.destroy()
      keys?.destroy()
    },
  }
}
