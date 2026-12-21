import { toast } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import { COL_HEADER_H, ROW_HEADER_W } from '../../canvas/constants.js'
import { importedText } from '../../core/date-order.js'
import {
  DEFAULT_COL_W,
  DEFAULT_ROW_H,
  DEFAULT_TOTAL_ROWS,
  MIN_COL_W,
  MIN_ROW_H,
} from '../../core/view-model.js'
import { adjustFormula, renameSheetsInFormula } from '../../engine/formula-adjust.js'
import { readCharts, sheetPaths } from '../../engine/xlsx-charts.js'
import { buildXlsx } from '../../engine/xlsx-export.js'
import { fromXlsxCell } from '../../engine/xlsx-io.js'
import {
  cfFromXlsx,
  colWidthFromXlsx,
  commonFont,
  customDefaultHeight,
  customHeightRows,
  refToRects,
  rowHeightFromXlsx,
  rowsShownByDefault,
  savedActiveCell,
  savedTopLeft,
  styleFromXlsx,
  tabColorFromXlsx,
  themePalette,
} from '../../engine/xlsx-style.js'
import { cellId } from '../../utils/cells.js'
import { holdingPage, withProgress } from './feedback'
import { DEFAULT_LOCATION, isOneSheetOnly } from './importLocation'
import { indexRuns, isPrintable, printedGrid, printHtml } from './printView'

const EXCEL_SHORT_DATE = 'mm-dd-yy'

function _parseCSV(text) {
  const rows = []
  const s = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  let i = 0

  while (i < s.length) {
    const row = []
    while (true) {
      if (s[i] === '"') {
        i++
        let cell = ''
        while (i < s.length) {
          if (s[i] === '"' && s[i + 1] === '"') {
            cell += '"'
            i += 2
          } else if (s[i] === '"') {
            i++
            break
          } else cell += s[i++]
        }
        row.push(cell)
      } else {
        const start = i
        while (i < s.length && s[i] !== ',' && s[i] !== '\n') i++
        row.push(s.slice(start, i))
      }
      if (i >= s.length || s[i] === '\n') {
        i++
        break
      }
      i++
    }
    rows.push(row)
  }
  return rows
}

async function _excel() {
  const mod = await import('exceljs')
  return mod.default ?? mod
}

async function _toXlsx(buf) {
  const { read, write } = await import('xlsx')
  const wb = read(buf, { type: 'array', cellFormula: true, cellNF: true })
  return write(wb, { type: 'array', bookType: 'xlsx' })
}

async function _customHeights(zip) {
  try {
    const out = new Map()
    for (const [name, path] of await sheetPaths(zip)) {
      const xml = (await zip.file(path)?.async('string')) ?? ''
      out.set(name, {
        rows: customHeightRows(xml),
        sheet: customDefaultHeight(xml),
        byDefault: rowsShownByDefault(xml),
        topLeft: savedTopLeft(xml),
        active: savedActiveCell(xml),
      })
    }
    return out
  } catch {
    return null
  }
}

async function _zip(buf) {
  try {
    const mod = await import('jszip')
    return await (mod.default ?? mod).loadAsync(buf)
  } catch {
    return null
  }
}

function _withNumFmt(fmt, numberFormat) {
  const out = numberFormat ? { ...fmt, numberFormat } : fmt
  return Object.keys(out).length ? out : null
}

function _cellIn(cell) {
  let v = cell.value
  let isError = false
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('formula' in v || 'sharedFormula' in v || 'result' in v) v = v.result
    else if (v.richText) v = v.richText.map((r) => r.text).join('')
    else if ('text' in v) v = v.text
    else if ('error' in v) {
      v = v.error
      isError = true
    }
  }
  if (v instanceof Date) v = v.getTime() / 86400000 + 25569
  const t = isError ? 'e' : typeof v === 'boolean' ? 'b' : typeof v === 'number' ? 'n' : 's'
  return { t, v, f: cell.formula, z: cell.numFmt }
}

/**
 * @param {object} opts
 * @param {object} opts.cells – the workbook, through IronCalc:
 *   readSheet(sn, { numFmts, numbers }) → Promise<{ inputs, displays, numFmts?, numbers? }>, rows
 *     from A1 to the last used cell ([] when the sheet is empty);
 *   write(sn, map) writes a {cellId: input} map; addSheet(name) adds a sheet;
 *   extent(sn) → Promise of its used extent, null when empty; idle() resolves once
 *   all of it applied; usedCells(sn) → Promise of its filled cells;
 *   read(sn, rect, { numbers }) reads a rect.
 * @param {() => string[]} opts.sheetNames – the tab list
 * @param {() => string}  opts.getCurrentTitle – current document title
 * @param {() => void}    opts.repopulateGrid  – full canvas repaint
 * @param {() => void}    opts.syncFlags       – sync undo/redo button state
 * @param {() => void}    opts.recordUndoStep  – record the workbook as one undo step
 * @param {import('vue').Ref<boolean>} opts.isDirty – dirty flag ref
 * @param {() => boolean} [opts.isDayFirst] – whether the sheet writes the day first
 * @param {(at: Record<string, string>, active: Record<string, string>) => void} [opts.openAt] – show each imported sheet from the cell its file was saved scrolled to, with the cell it had active
 * @param {() => Promise<void>} [opts.flush] – resolves once the server has every change made so far
 * @param {<T>(run: () => Promise<T>) => Promise<T>} [opts.holdSaves] – runs an import as one change, saved after it ends
 * @param {(file: { name: string, sheets: number }) => Promise<import('./importLocation').ImportLocation | null>} [opts.askLocation] – where the file's data goes; null cancels the import
 * @param {(name: string) => boolean} [opts.deleteSheet] – deletes a sheet, as its tab menu does
 * @param {(name: string, opts?: { names?: boolean }) => void} [opts.clearLooks] – drops a sheet's formats, merges, rules, notes, objects and sizes, keeping its cells; names: also its named ranges
 * @param {() => { row: number, col: number } | null} [opts.getActiveCell] – the selected cell
 */
export function useExportImport({
  cells,
  sheetNames,
  currentSheet,
  getCurrentTitle,
  getFormats,
  getMerge,
  getCondFormat,
  getCharts,
  getSheetStores,
  getHiddenGridlines,
  getTabColors,
  getViews,
  setViews,
  renameSheet,
  repopulateGrid,
  syncNames,
  switchSheet,
  syncFlags,
  recordUndoStep,
  isDirty,
  isDayFirst,
  openAt,
  flush,
  holdSaves = (run) => run(),
  askLocation,
  deleteSheet,
  clearLooks,
  getActiveCell,
}) {
  function _fileName(ext) {
    return `${getCurrentTitle() || 'sheet'}.${ext}`
  }

  function _download(blob, name) {
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: name,
    })
    a.click()
  }

  async function _downloading(ext, build) {
    const name = _fileName(ext)
    await withProgress(__('Preparing {0}…', [name]), async () => _download(await build(), name), {
      failed: __("Couldn't download {0}", [name]),
    })
  }

  function exportCSV() {
    return _downloading('csv', _csvBlob)
  }

  async function _csvBlob() {
    const { displays } = await cells.readSheet(currentSheet.value)
    const csv = displays
      .map((row) =>
        row
          .map((v) => {
            const s = String(v ?? '')
            return s.includes(',') || s.includes('"') || s.includes('\n')
              ? `"${s.replace(/"/g, '""')}"`
              : s
          })
          .join(','),
      )
      .join('\n')
    return new Blob([csv], { type: 'text/csv' })
  }

  async function buildXLSX() {
    const ExcelJS = await _excel()
    return buildXlsx(
      {
        cells,
        sheetNames,
        formats: getFormats?.(),
        merge: getMerge?.(),
        condFormat: getCondFormat?.(),
        charts: getCharts?.(),
        hiddenGridlines: getHiddenGridlines?.(),
        tabColors: getTabColors?.(),
        views: getViews?.() || {},
        isDayFirst: !!isDayFirst?.(),
      },
      { newBook: () => new ExcelJS.Workbook(), loadZip: _zip },
    )
  }

  function exportXLSX() {
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    return _downloading('xlsx', async () => new Blob([await buildXLSX()], { type }))
  }

  function _shortDate(z) {
    return isDayFirst?.() && z === EXCEL_SHORT_DATE ? 'dd/mm/yyyy' : z
  }

  async function print(scope) {
    const win = window.open('', '_blank', 'width=900,height=700')
    if (!win) {
      toast.error(__('Allow pop-ups for this site to print'))
      return
    }
    const names = scope === 'all' ? sheetNames() : [currentSheet.value]
    const sheets = await withProgress(
      __('Preparing to print…'),
      async () => {
        const out = []
        for (const name of names) out.push(await _printable(name))
        return out
      },
      { failed: __("Couldn't print") },
    )
    if (!sheets) {
      win.close()
      return
    }
    win.document.write(printHtml(getCurrentTitle() || 'Untitled Sheet', sheets))
    win.document.close()
    win.focus()
    win.print()
  }

  async function _printable(name) {
    const formats = getFormats?.()
    const merge = getMerge?.()
    const condFormat = getCondFormat?.()
    const mergeAt = (id) => merge?.getMasterInfo(id, name) ?? null
    const { rows, cols } = printedGrid(await cells.usedCells(name), mergeAt)
    const { shown, numbers } = isPrintable(rows, cols)
      ? await _readPrinted(name, rows, cols)
      : { shown: new Map(), numbers: new Set() }
    await condFormat?.loadStats(name)
    const valueOf = (id) => shown.get(id) ?? ''
    return {
      name,
      rows,
      cols,
      shown: valueOf,
      isDayFirst: !!isDayFirst?.(),
      numbers,
      format: (id, value) => ({
        ...formats?.get(id, name),
        ...condFormat?.getFormatOverride(id, value, name, valueOf),
      }),
      mergeAt,
      isCovered: (id) => !!merge?.isSlave(id, name),
    }
  }

  async function _readPrinted(name, rows, cols) {
    const shown = new Map()
    const numbers = new Set()
    for (const [r0, r1] of indexRuns(rows)) {
      for (const [c0, c1] of indexRuns(cols)) {
        const read = await cells.read(name, { r0, c0, r1, c1 }, { numbers: true })
        read.displays.forEach((row, r) =>
          row.forEach((value, c) => {
            if (value !== '') shown.set(cellId(r0 + r, c0 + c), value)
          }),
        )
        for (const id of read.numbers) numbers.add(id)
      }
    }
    return { shown, numbers }
  }

  const CHUNK_ROWS = 2000
  const WRITE_CHUNK = 50_000

  function _yield() {
    return new Promise((r) => setTimeout(r, 0))
  }

  let _written = new Map()

  function _writer(sn) {
    let map = {}
    let n = 0
    if (!_written.has(sn)) _written.set(sn, new Set())
    const wrote = _written.get(sn)
    return {
      add(id, value) {
        map[id] = value
        wrote.add(id)
        if (++n % WRITE_CHUNK === 0) this.flush()
      },
      flush() {
        if (Object.keys(map).length) cells.write(sn, map, { imported: true })
        map = {}
      },
    }
  }

  async function _importing(e, fallback, read, ingest, done) {
    const file = e.target.files?.[0]
    if (!file) return
    const name = file.name || fallback
    const working = __('Importing {0}…', [name])
    const failed = __("Couldn't import {0}", [name])
    try {
      const book = await withProgress(working, () => holdingPage(() => read(file, name)), {
        failed,
      })
      if (!book) return
      const where = askLocation
        ? await askLocation({ name, sheets: book.sheets })
        : DEFAULT_LOCATION
      if (!where) return
      await withProgress(
        working,
        () =>
          holdingPage(async () => {
            _written = new Map()
            const count = await holdSaves(() => ingest(book, where))
            await flush?.()
            return count
          }),
        { failed, done },
      )
    } finally {
      e.target.value = ''
    }
  }

  function importXLSX(e) {
    return _importing(e, 'book.xlsx', _readWorkbook, _ingestBook, (n) =>
      n === 1 ? __('Imported 1 sheet') : __('Imported {0} sheets', [n]),
    )
  }

  async function _readWorkbook(file, name) {
    const ExcelJS = await _excel()
    let buf = await file.arrayBuffer()
    if (!/\.xls[xm]$/i.test(name)) buf = await _toXlsx(buf)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    if (!wb.worksheets.length) throw new Error(__('The file has no sheets'))
    return { wb, buf, sheets: wb.worksheets.length }
  }

  async function _ingestBook({ wb, buf }, where) {
    const zip = await _zip(buf)
    const sn = currentSheet.value
    if (where === 'replaceBook' || where === 'replaceTab') {
      const plan = await _replacing(
        wb.worksheets.map((ws) => ws.name),
        where,
      )
      await _ingestWorkbook(wb, zip, plan)
      return plan.targets.length
    }
    if (isOneSheetOnly(where)) {
      const ws = wb.worksheets[0]
      const at = await _pasteAt(sn, where)
      await _ingestWorksheet(ws, _stores(wb), sn, { [ws.name]: sn }, null, at)
      await cells.idle().catch(() => {})
      _finish(sn)
      return 1
    }
    await _ingestWorkbook(wb, zip)
    return wb.worksheets.length
  }

  async function _replacing(names, where) {
    const old = sheetNames()
    const reused = new Map()
    if (where === 'replaceTab') {
      const sn = currentSheet.value
      reused.set(sn, await _reuse(sn, false))
      return { targets: [sn], reused, gone: [] }
    }
    const byName = new Map(old.map((n) => [n.toLowerCase(), n]))
    const taken = new Set()
    const targets = names.map((name) => {
      const unique = _uniqueSheetName(name, taken)
      taken.add(unique.toLowerCase())
      return byName.get(unique.toLowerCase()) ?? unique
    })
    for (const name of targets) if (old.includes(name)) reused.set(name, await _reuse(name, true))
    return { targets, reused, gone: old.filter((n) => !reused.has(n)) }
  }

  async function _reuse(sn, withNames) {
    const had = (await cells.usedCells?.(sn)) ?? []
    clearLooks?.(sn, { names: withNames })
    return had
  }

  function _blankLeftovers(sn, had) {
    const wrote = new Set(_written.get(sn))
    const out = _writer(sn)
    for (const { row, col } of had) {
      const id = cellId(row, col)
      if (!wrote.has(id)) out.add(id, '')
    }
    out.flush()
  }

  function _replaced({ gone }) {
    syncNames?.()
    for (const name of gone) deleteSheet?.(name)
  }

  async function _pasteAt(sn, where) {
    if (where === 'atCell') return getActiveCell?.() ?? { row: 0, col: 0 }
    const ext = await cells.extent?.(sn)
    return { row: ext ? ext.maxRow + 1 : 0, col: 0 }
  }

  function _finish(sn) {
    syncNames?.()
    if (sn !== currentSheet.value) switchSheet?.(sn)
    repopulateGrid()
    recordUndoStep?.()
    syncFlags()
    isDirty.value = true
  }

  function _stores(wb) {
    return {
      formats: getFormats?.(),
      merge: getMerge?.(),
      condFormat: getCondFormat?.(),
      theme: themePalette(wb._themes?.theme1),
    }
  }

  async function _ingestWorkbook(wb, zip, plan = null) {
    const stores = _stores(wb)
    const heights = zip && (await _customHeights(zip))
    const sheets = plan ? wb.worksheets.slice(0, plan.targets.length) : wb.worksheets
    let blank = !plan && sheets.length ? await _blankSheet() : null
    const existing = new Set(
      sheetNames()
        .filter((n) => n !== blank)
        .map((n) => n.toLowerCase()),
    )
    const renames = {}
    sheets.forEach((ws, i) => {
      renames[ws.name] = plan ? plan.targets[i] : _uniqueSheetName(ws.name, existing)
      if (!plan && i === 0 && blank?.toLowerCase() === renames[ws.name].toLowerCase())
        renames[ws.name] = blank
      existing.add(renames[ws.name].toLowerCase())
    })
    const views = {}
    const savedAt = {}
    const savedActive = {}
    let firstAdded = null
    try {
      for (const ws of sheets) {
        const name = renames[ws.name]
        const had = plan?.reused.get(name)
        if (!had && (!blank || !renameSheet(blank, name))) cells.addSheet(name)
        blank = null
        if (!firstAdded) firstAdded = name
        views[name] = await _ingestWorksheet(ws, stores, name, renames, heights?.get(ws.name))
        if (had) _blankLeftovers(name, had)
        const saved = heights?.get(ws.name)
        if (saved?.topLeft) savedAt[name] = saved.topLeft
        if (saved?.topLeft && saved.active) savedActive[name] = saved.active
      }
      if (zip) await _ingestCharts(zip, renames, views)
      if (plan) _replaced(plan)
    } finally {
      await cells.idle().catch(() => {})
      syncNames?.()
      if (setViews && Object.keys(views).length) setViews({ ...getViews?.(), ...views })
      if (firstAdded) {
        switchSheet?.(firstAdded)
        if (Object.keys(savedAt).length) openAt?.(savedAt, savedActive)
        recordUndoStep?.()
        syncFlags()
        isDirty.value = true
      } else {
        repopulateGrid()
      }
    }
  }

  async function _blankSheet() {
    const names = sheetNames()
    if (!renameSheet || !cells.extent || names.length !== 1) return null
    const sn = names[0]
    const layers = getFormats?.()?.snapshot?.()?.[sn] || {}
    const used =
      ['cells', 'cols', 'rows'].some((k) => Object.keys(layers[k] || {}).length) ||
      Object.keys(getMerge?.()?.snapshot()?.[sn]?.masterMap || {}).length ||
      getCondFormat?.()?.getRules(sn)?.length ||
      getCharts?.()
        ?.list()
        .some((c) => c.position?.sheet === sn || c.sourceSheet === sn) ||
      (getSheetStores?.() || []).some((s) => Object.keys(s.snapshot()?.[sn] || {}).length)
    if (used) return null
    return (await cells.extent(sn)) ? null : sn
  }

  async function _ingestCharts(zip, renames, views) {
    const charts = getCharts?.()
    if (!charts) return
    const named = new Map(Object.entries(renames).map(([k, v]) => [k.toLowerCase(), v]))
    const as = (sheet) => named.get(String(sheet).toLowerCase())
    const read = await readCharts(zip, (sheet) => views[as(sheet)])
    let skipped = read.skipped
    for (const { sheet, spec, x, y, width, height } of read.charts) {
      if (!as(sheet) || !as(spec.sourceSheet)) {
        skipped++
        continue
      }
      charts.add({
        ...spec,
        sourceSheet: as(spec.sourceSheet),
        position: {
          sheet: as(sheet),
          x: x + ROW_HEADER_W,
          y: y + COL_HEADER_H,
          width,
          height,
        },
      })
    }

    if (skipped) {
      let title = __('{0} charts not imported', [skipped])
      if (skipped === 1) {
        title = __('1 chart not imported')
      }

      toast.info(title, {
        description: __(
          "Only bar, line, area, pie and scatter charts come in. Data must be in columns on the file's own sheets.",
        ),
      })
    }
  }

  async function _ingestWorksheet(
    ws,
    { formats, merge, condFormat, theme },
    name,
    renames,
    custom,
    at = null,
  ) {
    const [dr, dc] = at ? [at.row, at.col] : [0, 0]
    const view = {
      colW: {},
      rowH: {},
      freezeRows: 0,
      freezeCols: 0,
      hiddenRows: [],
      hiddenCols: [],
      manualRows: [],
    }
    const defaults = _sheetDefaults(ws, custom)
    if (defaults.rowH) view.defaultRowH = defaults.rowH
    if (defaults.colW) view.defaultColW = defaults.colW
    const defaultH = defaults.rowH ?? DEFAULT_ROW_H
    const defaultW = defaults.colW ?? DEFAULT_COL_W
    const all = []
    ws.eachRow({ includeEmpty: true }, (row) => {
      const r = row.number - 1
      const h = row.height && rowHeightFromXlsx(row.height)
      if (h && h !== defaultH && !(row.hidden && h < MIN_ROW_H)) {
        view.rowH[r] = Math.max(MIN_ROW_H, h)
        if (!custom || custom.rows.has(r)) view.manualRows.push(r)
      }
      if (row.hidden && !custom?.byDefault) view.hiddenRows.push(r)
      row.eachCell({ includeEmpty: true }, (cell) => {
        if (!cell.isMerged || cell.master === cell) all.push(cell)
      })
    })
    if (custom?.byDefault) {
      const { shown, listed } = custom.byDefault
      for (let r = 0; r < Math.max(DEFAULT_TOTAL_ROWS, listed); r++)
        if (!shown.has(r)) view.hiddenRows.push(r)
    }
    const opts = { theme, font: commonFont(all.map((c) => c.style)) }

    const out = _writer(name)
    const fmts = []
    let n = 0
    for (const cell of all) {
      const id = cellId(cell.row - 1 + dr, cell.col - 1 + dc)
      const read = _cellIn(cell)
      const { value, fmt } = fromXlsxCell({ ...read, z: _shortDate(cell.numFmt) })
      if (read.t === 's' && !read.f && value)
        out.add(id, importedText(value, isDayFirst?.() ? 'dmy' : 'mdy'))
      else if (value !== '' && value != null)
        out.add(id, adjustFormula(renameSheetsInFormula(value, renames), dr, dc))
      const f = _withNumFmt(styleFromXlsx(cell.style, opts), fmt)
      if (f) fmts.push([id, f])
      if (++n % CHUNK_ROWS === 0) await _yield()
    }
    out.flush()

    if (at) {
      if (formats) for (const [id, f] of fmts) formats.set(id, f, name)
      if (merge)
        for (const m of Object.values(ws._merges || {}))
          for (const { r0, c0, r1, c1 } of refToRects(m.range))
            merge.merge(r0 + dr, c0 + dc, r1 + dr, c1 + dc, name)
      return null
    }

    const cols = ws.columns || []
    const colCount = Math.max(cols.length, ws.columnCount)
    for (let c = 0; c < colCount; c++) {
      const col = cols[c]
      const w = col?.isCustomWidth && colWidthFromXlsx(col.width)
      if (w && w !== defaultW && !(col.hidden && w < MIN_COL_W))
        view.colW[c] = Math.max(MIN_COL_W, w)
      if (col?.hidden) view.hiddenCols.push(c)
      const f = _withNumFmt(
        { valign: 'bottom', ...styleFromXlsx(col?.style, opts) },
        fromXlsxCell({ z: _shortDate(col?.style?.numFmt) }).fmt,
      )
      formats?.setCol(c, f, name)
    }
    if (formats) {
      ws.eachRow({ includeEmpty: true }, (row) => {
        const f = _withNumFmt(
          styleFromXlsx(row.style, opts),
          fromXlsxCell({ z: _shortDate(row.style?.numFmt) }).fmt,
        )
        if (f) formats.setRow(row.number - 1, f, name)
      })
      for (const [id, f] of fmts) formats.set(id, f, name)
    }

    const isGridHidden = (ws.views || []).some((v) => v.showGridLines === false)
    getHiddenGridlines?.().set(name, isGridHidden || null)
    getTabColors?.().set(name, tabColorFromXlsx(ws.properties?.tabColor, theme))
    const frozen = (ws.views || []).find((v) => v.state === 'frozen')
    if (frozen) {
      view.freezeRows = frozen.ySplit || 0
      view.freezeCols = frozen.xSplit || 0
    }
    if (merge)
      for (const m of Object.values(ws._merges || {}))
        for (const { r0, c0, r1, c1 } of refToRects(m.range)) merge.merge(r0, c0, r1, c1, name)
    if (condFormat)
      for (const cf of ws.conditionalFormattings || [])
        for (const rule of cfFromXlsx(cf, { theme })) condFormat.addRule(rule, name)
    return view
  }

  function _sheetDefaults(ws, custom) {
    const out = {}
    const h = custom?.sheet && rowHeightFromXlsx(ws.properties?.defaultRowHeight || 0)
    if (h && h !== DEFAULT_ROW_H) out.rowH = Math.max(MIN_ROW_H, h)
    const chars = ws.properties?.defaultColWidth
    const w = chars && colWidthFromXlsx(chars)
    if (w && w !== DEFAULT_COL_W) out.colW = Math.max(MIN_COL_W, w)
    return out
  }

  function _uniqueSheetName(name, existing) {
    const base = String(name || 'Sheet').trim() || 'Sheet'
    let out = base,
      n = 1
    while (existing.has(out.toLowerCase())) out = `${base} (${++n})`
    return out
  }

  function importCSV(e) {
    return _importing(
      e,
      'data.csv',
      async (file, name) => ({ rows: _parseCSV(await file.text()), name, sheets: 1 }),
      _ingestCsv,
      (n) => (n === 1 ? __('Imported 1 row') : __('Imported {0} rows', [n])),
    )
  }

  async function _ingestCsv({ rows, name }, where) {
    const title = name.replace(/\.[^.]*$/, '') || 'Sheet'
    if (where === 'replaceBook' || where === 'replaceTab') {
      const plan = await _replacing([title], where)
      const [sn] = plan.targets
      const had = plan.reused.get(sn)
      if (!had) cells.addSheet(sn)
      await _writeRows(rows, sn, { row: 0, col: 0 })
      if (had) _blankLeftovers(sn, had)
      _replaced(plan)
      return _rowsIn(rows, sn)
    }
    const sn = where === 'insert' ? await _newSheet(title) : currentSheet.value
    const at = where === 'insert' ? { row: 0, col: 0 } : await _pasteAt(sn, where)
    await _writeRows(rows, sn, at)
    return _rowsIn(rows, sn)
  }

  async function _rowsIn(rows, sn) {
    await cells.idle().catch(() => {})
    _finish(sn)
    return rows.length
  }

  async function _newSheet(title) {
    const blank = await _blankSheet()
    const name = _uniqueSheetName(
      title,
      new Set(
        sheetNames()
          .filter((n) => n !== blank)
          .map((n) => n.toLowerCase()),
      ),
    )
    if (!blank || !renameSheet(blank, name)) cells.addSheet(name)
    return name
  }

  function _named(sheet, title) {
    const name = _uniqueSheetName(title, new Set())
    return renameSheet(sheet, name) ? name : sheet
  }

  async function _writeRows(rows, sn, { row: dr, col: dc }) {
    const out = _writer(sn)
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      if (!row) continue
      for (let c = 0; c < row.length; c++) {
        const val = row[c]
        if (val !== '' && val != null)
          out.add(cellId(r + dr, c + dc), adjustFormula(String(val), dr, dc))
      }
      if ((r + 1) % CHUNK_ROWS === 0) await _yield()
    }
    out.flush()
  }

  return { exportCSV, exportXLSX, buildXLSX, print, importCSV, importXLSX }
}
