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
import { renameSheetsInFormula } from '../../engine/formula-adjust.js'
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
 *   write(sn, map) writes a {cellId: input} map; clear(sn) → Promise, empties
 *   the sheet's cells; addSheet(name) adds a sheet; extent(sn) → Promise of
 *   its used extent, null when empty; idle() resolves once all of it applied;
 *   usedCells(sn) → Promise of its filled cells; read(sn, rect, { numbers }) reads a rect.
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

  function _writer(sn) {
    let map = {}
    let n = 0
    return {
      add(id, value) {
        map[id] = value
        if (++n % WRITE_CHUNK === 0) this.flush()
      },
      flush() {
        if (Object.keys(map).length) cells.write(sn, map, { imported: true })
        map = {}
      },
    }
  }

  async function _importing(e, fallback, run, done) {
    const file = e.target.files?.[0]
    if (!file) return
    const name = file.name || fallback
    try {
      await withProgress(
        __('Importing {0}…', [name]),
        () =>
          holdingPage(async () => {
            const count = await holdSaves(() => run(file, name))
            await flush?.()
            return count
          }),
        { failed: __("Couldn't import {0}", [name]), done },
      )
    } finally {
      e.target.value = ''
    }
  }

  function importXLSX(e) {
    return _importing(e, 'book.xlsx', _importWorkbook, (n) =>
      n === 1 ? __('Imported 1 sheet') : __('Imported {0} sheets', [n]),
    )
  }

  async function _importWorkbook(file, name) {
    const ExcelJS = await _excel()
    let buf = await file.arrayBuffer()
    if (!/\.xls[xm]$/i.test(name)) buf = await _toXlsx(buf)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    if (!wb.worksheets.length) throw new Error(__('The file has no sheets'))
    await _ingestWorkbook(wb, await _zip(buf))
    return wb.worksheets.length
  }

  async function _ingestWorkbook(wb, zip) {
    const stores = {
      formats: getFormats?.(),
      merge: getMerge?.(),
      condFormat: getCondFormat?.(),
      theme: themePalette(wb._themes?.theme1),
    }
    const heights = zip && (await _customHeights(zip))
    let blank = wb.worksheets.length ? await _blankSheet() : null
    const existing = new Set(
      sheetNames()
        .filter((n) => n !== blank)
        .map((n) => n.toLowerCase()),
    )
    const renames = {}
    for (const ws of wb.worksheets) {
      renames[ws.name] = _uniqueSheetName(ws.name, existing)
      if (ws === wb.worksheets[0] && blank?.toLowerCase() === renames[ws.name].toLowerCase())
        renames[ws.name] = blank
      existing.add(renames[ws.name].toLowerCase())
    }
    const views = {}
    const savedAt = {}
    const savedActive = {}
    let firstAdded = null
    try {
      for (const ws of wb.worksheets) {
        const name = renames[ws.name]
        if (!blank || !renameSheet(blank, name)) cells.addSheet(name)
        blank = null
        if (!firstAdded) firstAdded = name
        views[name] = await _ingestWorksheet(ws, stores, name, renames, heights?.get(ws.name))
        const saved = heights?.get(ws.name)
        if (saved?.topLeft) savedAt[name] = saved.topLeft
        if (saved?.topLeft && saved.active) savedActive[name] = saved.active
      }
      if (zip) await _ingestCharts(zip, renames, views)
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
  ) {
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
      const id = cellId(cell.row - 1, cell.col - 1)
      const read = _cellIn(cell)
      const { value, fmt } = fromXlsxCell({ ...read, z: _shortDate(cell.numFmt) })
      if (read.t === 's' && !read.f && value)
        out.add(id, importedText(value, isDayFirst?.() ? 'dmy' : 'mdy'))
      else if (value !== '' && value != null) out.add(id, renameSheetsInFormula(value, renames))
      const f = _withNumFmt(styleFromXlsx(cell.style, opts), fmt)
      if (f) fmts.push([id, f])
      if (++n % CHUNK_ROWS === 0) await _yield()
    }
    out.flush()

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
      async (file) => {
        const rows = _parseCSV(await file.text())
        await _ingestRows(rows)
        return rows.length
      },
      (n) => (n === 1 ? __('Imported 1 row') : __('Imported {0} rows', [n])),
    )
  }

  async function _ingestRows(rows) {
    const sn = currentSheet.value
    await cells.clear(sn)
    const out = _writer(sn)
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      if (!row) continue
      for (let c = 0; c < row.length; c++) {
        const val = row[c]
        if (val !== '' && val != null) out.add(cellId(r, c), String(val))
      }
      if ((r + 1) % CHUNK_ROWS === 0) await _yield()
    }
    out.flush()
    await cells.idle().catch(() => {})
    recordUndoStep?.()
    syncFlags()
    isDirty.value = true
  }

  return { exportCSV, exportXLSX, buildXLSX, print, importCSV, importXLSX }
}
