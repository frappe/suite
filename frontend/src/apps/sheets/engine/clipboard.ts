import { fromDayFirst, toDayFirst } from '../core/date-order.js'
import type { SelMode } from '../core/view-model.js'
import { cellId, colLabel, parseCellId } from '../utils/cells.js'
import { parseNumberFmt } from '../utils/format-number.js'
import type { CondFormatEngine } from './cond-format.js'
import type { Format, FormatsEngine } from './formats.js'
import { adjustFormula } from './formula-adjust.js'
import { inheritFormats, sureLook, type FormatLook, type ReadTyped } from './formula-format.js'
import { detectHyperlink } from './links.js'
import { moveRefs, type CellMove } from './move-refs.js'
import type { ProtectionEngine } from './protection.js'
import type {
  CellPort,
  CellPos,
  CopiedArea,
  Rect,
  SheetCell,
  SheetFormulas,
  SheetRect,
} from './types.js'
import type { ValidationEngine, ValidationRule } from './validation.js'
import { numFmtFromEngine } from './xlsx-io.js'

export type PasteKind = 'all' | 'values' | 'formulas' | 'formats'

type Selected = Rect & { mode?: SelMode }

type HistoryPush = (() => void) | null | undefined

export interface ClipboardDeps {
  cells: CellPort & {
    formulas(): Promise<SheetFormulas[]>
    overwrite(sheet: string, map: Record<string, string>): Promise<void>
    copy?(area: SheetRect): void
    copied?(): Promise<CopiedArea | null>
    move?(from: SheetRect, to: SheetCell): boolean
  }
  getCurrentSheet: () => string
  formats?: Pick<FormatsEngine, 'get' | 'set' | 'clear'> | null
  condFormat?: Pick<CondFormatEngine, 'addRulesForRange' | 'moveRules'> | null
  followMove?: ((move: CellMove) => void) | null
  validation?: Pick<ValidationEngine, 'get' | 'set' | 'clear'> | null
  getPivotAt?: ((sel: Rect, sheet: string) => unknown) | null
  createPivotFromPaste?: ((pivot: unknown, anchorId: string, sheet: string) => unknown) | null
  protection?: Pick<ProtectionEngine, 'isProtected'> | null
  isDayFirst?: () => boolean
  hasTypedFormat?: (id: string, sheet: string) => boolean | undefined
  readTypedFormats?: ReadTyped
}

interface Target {
  r: number
  c: number
  dr: number
  dc: number
}

export type Clipboard = ReturnType<typeof createClipboard>

const COPIED_ORDER = 'sheets:copied-date-order'
const DATE_CODE = /^[md]{1,2}[-/.]/i

export class SystemClipboardError extends Error {
  override name = 'SystemClipboardError'
}

export function createClipboard({
  cells,
  getCurrentSheet,
  formats,
  condFormat = null,
  followMove = null,
  validation = null,
  getPivotAt = null,
  createPivotFromPaste = null,
  protection = null,
  isDayFirst = () => false,
  hasTypedFormat = () => false,
  readTypedFormats,
}: ClipboardDeps) {
  let _data: Record<string, string> | null = null
  let _shown: Record<string, string> | null = null
  let _dateTexts = new Set<string>()
  let _fmts: Record<string, Format> | null = null
  let _vals: Record<string, ValidationRule | null> | null = null
  let _mode: 'copy' | 'cut' | null = null
  let _srcSel: Selected | null = null
  let _srcSheet: string | null = null
  let _pivot: unknown
  let _ready: Promise<void> | null = null
  let _systemText: string | null = null

  function _capture(sel: Selected, mode: 'copy' | 'cut') {
    const { r0, c0, r1, c1 } = sel
    const sn = getCurrentSheet()
    _data = _shown = _systemText = null
    const fmts: Record<string, Format> = {}
    const vals: Record<string, ValidationRule | null> = {}
    _fmts = fmts
    _vals = vals
    _mode = mode
    _srcSel = sel
    _srcSheet = sn
    _pivot = getPivotAt ? getPivotAt(sel, sn) : null
    cells.copy?.({ r0, c0, r1, c1, sheet: sn })
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const key = `${r - r0},${c - c0}`
        const id = colLabel(c) + (r + 1)
        fmts[key] = formats ? { ...formats.get(id, sn) } : {}
        vals[key] = validation ? validation.get(id, sn) : null
      }
    }
    const ready: Promise<void> = cells.read(sn, sel, { numFmts: true }).then(
      ({ inputs, displays, numFmts }) => {
        if (_ready !== ready) return
        const data: Record<string, string> = {}
        const shown: Record<string, string> = {}
        _data = data
        _shown = shown
        _dateTexts = new Set()
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const key = `${r - r0},${c - c0}`
            data[key] = inputs[r - r0]?.[c - c0] ?? ''
            shown[key] = displays[r - r0]?.[c - c0] ?? ''
            const code = numFmts?.[r - r0]?.[c - c0]
            if (!DATE_CODE.test(code ?? '') && _looksLikeDate(String(shown[key])))
              _dateTexts.add(key)
            const engineFmt = numFmtFromEngine(code)
            const fmt = fmts[key]
            if (engineFmt && fmt && !fmt.numberFormat)
              fmt.numberFormat =
                parseNumberFmt(engineFmt).type === 'number' ? `custom:${code}` : engineFmt
          }
        }
      },
      (e: unknown) => {
        if (_ready === ready) clear()
        throw e
      },
    )
    _ready = ready
    return ready
  }

  async function _writeSystem(sel: Rect): Promise<void> {
    const shown = _shown
    if (!shown) return
    const rows = []
    for (let dr = 0; dr <= sel.r1 - sel.r0; dr++) {
      const row = []
      for (let dc = 0; dc <= sel.c1 - sel.c0; dc++)
        row.push(String(shown[`${dr},${dc}`]).replace(/\t|\n/g, ' '))
      rows.push(row.join('\t'))
    }
    if (typeof navigator !== 'undefined') {
      const text = rows.join('\n')
      _keepDateOrder(text)
      const ready = _ready
      try {
        await navigator.clipboard?.writeText(text)
      } catch (error) {
        throw new SystemClipboardError(error instanceof Error ? error.message : String(error))
      }
      if (navigator.clipboard && _ready === ready) _systemText = text
    }
  }

  function reorderDates(reorder: (text: string) => string) {
    for (const [key, text] of Object.entries(_data ?? {})) _data![key] = reorder(text)
    for (const [key, text] of Object.entries(_shown ?? {}))
      if (!_dateTexts.has(key)) _shown![key] = reorder(text)
  }

  function _looksLikeDate(text: string) {
    return toDayFirst(text) !== text || fromDayFirst(text) !== text
  }

  function _mark(text: string) {
    let hash = 0
    const norm = _normText(text)
    for (let i = 0; i < norm.length; i++) hash = (hash * 31 + norm.charCodeAt(i)) | 0
    return `${norm.length}:${hash}`
  }

  function _keepDateOrder(text: string) {
    try {
      const copied = `${isDayFirst() ? 'dmy' : 'mdy'}:${_mark(text)}`
      localStorage.setItem(COPIED_ORDER, [copied, ..._dateTexts].join('|'))
    } catch {}
  }

  function _inDateOrder(text: string, grid: string[][]) {
    let kept: string[] = []
    try {
      kept = (localStorage.getItem(COPIED_ORDER) ?? '').split('|')
    } catch {}
    if (kept[0] !== `${isDayFirst() ? 'mdy' : 'dmy'}:${_mark(text)}`) return grid
    const dateTexts = new Set(kept)
    const reorder = isDayFirst() ? toDayFirst : fromDayFirst
    return grid.map((row, r) =>
      row.map((cell, c) => (dateTexts.has(`${r},${c}`) ? cell : reorder(cell))),
    )
  }

  function _normText(s: string) {
    return s.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  }

  function isStale(systemText: string | null | undefined) {
    if (!_mode || _systemText == null || !systemText) return false
    return _normText(systemText) !== _normText(_systemText)
  }

  async function copy(sel: Selected) {
    await _capture(sel, 'copy')
    if (_srcSel === sel) await _writeSystem(sel)
  }

  async function cut(sel: Selected) {
    await _capture(sel, 'cut')
    if (_srcSel === sel) await _writeSystem(sel)
  }

  function _resolveTargets(
    anch: CellPos,
    destSel: Rect | null,
    data: Record<string, string>,
  ): Target[] {
    const targets: Target[] = []
    const keys = Object.keys(data)
    const srcRows = _srcSel ? _srcSel.r1 - _srcSel.r0 + 1 : 1
    const srcCols = _srcSel ? _srcSel.c1 - _srcSel.c0 + 1 : 1

    if (!destSel || (destSel.r0 === destSel.r1 && destSel.c0 === destSel.c1)) {
      for (const key of keys) {
        const [dr = 0, dc = 0] = key.split(',').map(Number)
        targets.push({ r: anch.row + dr, c: anch.col + dc, dr, dc })
      }
      return targets
    }

    const destRows = destSel.r1 - destSel.r0 + 1
    const destCols = destSel.c1 - destSel.c0 + 1
    const tileable = destRows % srcRows === 0 && destCols % srcCols === 0
    if (!tileable) {
      for (const key of keys) {
        const [dr = 0, dc = 0] = key.split(',').map(Number)
        targets.push({ r: anch.row + dr, c: anch.col + dc, dr, dc })
      }
      return targets
    }
    for (let r = destSel.r0; r <= destSel.r1; r++) {
      for (let c = destSel.c0; c <= destSel.c1; c++) {
        const dr = (r - destSel.r0) % srcRows
        const dc = (c - destSel.c0) % srcCols
        targets.push({ r, c, dr, dc })
      }
    }
    return targets
  }

  function _moveTo({ r, c, dr, dc }: Target, sheet: string): CellMove {
    if (!_srcSel || _srcSheet === null) throw new Error('Captured clipboard source is missing')
    const { r0, c0, r1, c1, mode } = _srcSel
    const rect = {
      r0,
      c0,
      r1: mode === 'col' || mode === 'all' ? Infinity : r1,
      c1: mode === 'row' || mode === 'all' ? Infinity : c1,
    }
    return { from: { sheet: _srcSheet, rect }, to: sheet, dr: r - r0 - dr, dc: c - c0 - dc }
  }

  function _followMove(formulas: SheetFormulas[], targets: Target[], sh: string) {
    const [first] = targets
    if (!first) return
    const move = _moveTo(first, sh)
    const { sheet: src, rect } = move.from
    const pasted = new Set(targets.map(({ r, c }) => cellId(r, c)))
    for (const { sheet, cells: found } of formulas) {
      const writes: Record<string, string> = {}
      for (const { row, col, input } of found) {
        const [r, c] = [row - 1, col - 1]
        const id = cellId(r, c)
        if (sheet === sh && pasted.has(id)) continue
        if (sheet === src && r >= rect.r0 && r <= rect.r1 && c >= rect.c0 && c <= rect.c1) continue
        const after = moveRefs(input, move, { sheet })
        if (after !== input) writes[id] = after
      }
      if (Object.keys(writes).length) cells.write(sheet, writes)
    }
  }

  async function _followSource(data: Record<string, string>) {
    const now = await cells.copied?.()
    if (!now || !_srcSel || data !== _data) return
    _srcSel = { ..._srcSel, ...now.rect }
    now.inputs.forEach((row, r) =>
      row.forEach((input, c) => {
        if (input.startsWith('=')) data[`${r},${c}`] = input
      }),
    )
  }

  async function paste(
    anchorId: string,
    historyPush?: HistoryPush,
    kind: PasteKind = 'all',
    destSel: Rect | null = null,
  ) {
    if (!_mode) return
    const sh = getCurrentSheet()
    await _ready?.catch(() => {})
    const formulas = _mode === 'cut' && kind !== 'formats' ? await cells.formulas() : []
    const data = _data
    if (!data) return
    const anch = parseCellId(anchorId)
    if (!anch) return
    await _followSource(data)
    const srcSel = _srcSel
    const shown = _shown
    if (!srcSel || !shown) throw new Error('Captured clipboard context is missing')

    if (_pivot && kind === 'all' && createPivotFromPaste) {
      return createPivotFromPaste(_pivot, anchorId, sh)
    }

    const targets = _resolveTargets(anch, destSel, data)

    if (protection && targets.some(({ r, c }) => protection.isProtected(r, c, sh))) {
      return { blocked: true }
    }

    const writes: Record<string, string> = {}
    let look: FormatLook = {
      numberFormatOf: (id, tab) => formats?.get(id, tab)['numberFormat'],
      hasTypedFormat,
    }
    const isMoved =
      _mode === 'cut' &&
      kind === 'all' &&
      _srcSheet !== null &&
      targets.length === Object.keys(data).length &&
      !!cells.move?.({ ...srcSel, sheet: _srcSheet }, { ...anch, sheet: sh })
    const wantValues = kind === 'all' || kind === 'formulas' || kind === 'values'
    if (wantValues && !isMoved) {
      for (const { r, c, dr, dc } of targets) {
        const id = colLabel(c) + (r + 1)
        const key = `${dr},${dc}`
        const raw = data[key]
        if (raw === undefined) throw new Error('Captured clipboard cell is missing')
        if (kind === 'all' || kind === 'formulas') {
          if (typeof raw !== 'string' || !raw.startsWith('=')) writes[id] = raw
          else if (_mode === 'cut') {
            const move = _moveTo({ r, c, dr, dc }, sh)
            writes[id] = moveRefs(raw, move, { sheet: move.from.sheet, newSheet: sh })
          } else writes[id] = adjustFormula(raw, r - (srcSel.r0 + dr), c - (srcSel.c0 + dc))
        } else {
          const isFormula = typeof raw === 'string' && raw.startsWith('=')
          if (!isFormula) writes[id] = raw
          else {
            const display = shown[key]
            if (display === undefined) throw new Error('Captured clipboard display is missing')
            writes[id] = display
          }
        }
      }
      if (kind === 'all' && _mode === 'copy' && formats)
        look = await sureLook(writes, sh, look, readTypedFormats)
      if (kind === 'all') cells.write(sh, writes)
      else await cells.overwrite(sh, writes)
      if (_mode === 'cut') _followMove(formulas, targets, sh)
    }
    const [first] = targets
    const cutMove = _mode === 'cut' && wantValues && first ? _moveTo(first, sh) : null
    if (cutMove) followMove?.(cutMove)

    if ((kind === 'all' || kind === 'formats') && (formats || validation)) {
      const fmts = _fmts
      if (!fmts) throw new Error('Captured clipboard formats are missing')
      for (const { r, c, dr, dc } of targets) {
        const id = colLabel(c) + (r + 1)
        const key = `${dr},${dc}`
        if (formats && fmts[key]) formats.set(id, fmts[key], sh)
        if (validation && _vals) {
          const rule = _vals[key]
          if (rule) validation.set(id, rule, sh)
          else validation.clear(id, sh)
        }
      }
    }
    if (kind === 'all' && _mode === 'copy' && formats)
      inheritFormats(writes, sh, {
        ...look,
        setNumberFormat: (id, tab, numberFormat) => formats.set(id, { numberFormat }, tab),
      })
    if (condFormat && _srcSel && (kind === 'all' || kind === 'formats')) {
      const rows = _srcSel.r1 - _srcSel.r0,
        cols = _srcSel.c1 - _srcSel.c0
      const [r0, c0] = cutMove
        ? [_srcSel.r0 + cutMove.dr, _srcSel.c0 + cutMove.dc]
        : [anch.row, anch.col]
      const dest = { r0, c0, r1: r0 + rows, c1: c0 + cols }
      if (cutMove && kind === 'all') condFormat.moveRules(cutMove, dest)
      else condFormat.addRulesForRange(_srcSel, dest, sh)
    }
    if (
      _mode === 'cut' &&
      _srcSel &&
      (kind === 'all' || kind === 'values' || kind === 'formulas')
    ) {
      const { r0, c0, r1, c1 } = _srcSel
      const src = _srcSheet
      if (src === null) throw new Error('Captured clipboard source sheet is missing')
      const destIds =
        src === sh ? new Set(targets.map(({ r, c }) => colLabel(c) + (r + 1))) : new Set()
      const clears: Record<string, string> = {}
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const id = colLabel(c) + (r + 1)
          if (destIds.has(id)) continue
          clears[id] = ''
          if (formats) formats.clear(id, src)
          if (validation) validation.clear(id, src)
        }
      if (!isMoved) cells.write(src, clears)
      clear()
    }
    historyPush?.()
    return undefined
  }

  function parseHTMLTable(html: string | null | undefined) {
    return _parseHTMLGrid(html)?.grid ?? null
  }

  function _parseHTMLGrid(
    html: string | null | undefined,
  ): { grid: string[][]; links: Record<string, string> } | null {
    if (!html || typeof DOMParser === 'undefined') return null
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const table = doc.querySelector('table')
    if (!table) return null
    const grid: string[][] = []
    const links: Record<string, string> = {}
    const rows = table.querySelectorAll(
      ':scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr',
    )
    for (const tr of rows) {
      const row: string[] = []
      for (const cell of tr.querySelectorAll(':scope > th, :scope > td')) {
        const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
        const href = cell.querySelector('a[href]')?.getAttribute('href')
        if (href && /^(https?:|mailto:)/i.test(href)) links[`${grid.length},${row.length}`] = href
        row.push(text)
        const span = parseInt(cell.getAttribute('colspan') || '1', 10)
        for (let i = 1; i < span; i++) row.push('')
      }
      grid.push(row)
    }
    while (grid.at(-1)?.every((c) => c === '')) grid.pop()
    return grid.length ? { grid, links } : null
  }

  async function pasteFromHTML(
    html: string | null | undefined,
    anchorId: string,
    historyPush?: HistoryPush,
    destSel: Rect | null = null,
  ) {
    const parsed = _parseHTMLGrid(html)
    if (!parsed) return false
    return _pasteGrid(parsed.grid, anchorId, historyPush, destSel, parsed.links)
  }

  async function pasteFromText(
    text: string | null | undefined,
    anchorId: string,
    historyPush?: HistoryPush,
    destSel: Rect | null = null,
  ) {
    if (!text?.trim()) return
    const grid = _inDateOrder(text, _textToGrid(text))
    return _pasteGrid(grid, anchorId, historyPush, destSel)
  }

  function _textToGrid(text: string) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trimEnd().split('\n')
    return lines.map((l) => l.split('\t'))
  }

  function _gridGeometry(grid: readonly string[][], _anch: CellPos, destSel: Rect | null) {
    const srcRows = grid.length
    const srcCols = grid.reduce((m, r) => Math.max(m, r.length), 0)
    const tileable =
      destSel &&
      !(destSel.r0 === destSel.r1 && destSel.c0 === destSel.c1) &&
      (destSel.r1 - destSel.r0 + 1) % srcRows === 0 &&
      (destSel.c1 - destSel.c0 + 1) % srcCols === 0
    return { srcRows, srcCols, tileable }
  }

  function _gridRect(grid: readonly string[][], anchorId: string, destSel: Rect | null = null) {
    const anch = parseCellId(anchorId)
    if (!anch) return null
    const { srcRows, srcCols, tileable } = _gridGeometry(grid, anch, destSel)
    if (tileable && destSel) {
      const d = destSel
      return { r0: d.r0, c0: d.c0, r1: d.r1, c1: d.c1 }
    }
    return { r0: anch.row, c0: anch.col, r1: anch.row + srcRows - 1, c1: anch.col + srcCols - 1 }
  }

  function measureTextPaste(
    text: string | null | undefined,
    anchorId: string,
    destSel: Rect | null = null,
  ) {
    if (!text?.trim()) return null
    return _gridRect(_textToGrid(text), anchorId, destSel)
  }

  function measureHTMLPaste(
    html: string | null | undefined,
    anchorId: string,
    destSel: Rect | null = null,
  ) {
    const grid = parseHTMLTable(html)
    if (!grid) return null
    return _gridRect(grid, anchorId, destSel)
  }

  async function _pasteGrid(
    grid: readonly string[][],
    anchorId: string,
    historyPush: HistoryPush,
    destSel: Rect | null = null,
    links: Record<string, string> | null = null,
  ) {
    const anch = parseCellId(anchorId)
    if (!anch) return false
    const { srcRows, srcCols, tileable } = _gridGeometry(grid, anch, destSel)
    const sn = getCurrentSheet()

    const writes: Record<string, string> = {}
    const linkAt: Record<string, string | null> = {}
    const place = (id: string, val: string, dr: number, dc: number) => {
      writes[id] = val
      const url = links?.[`${dr},${dc}`] ?? detectHyperlink(val)
      if (url) linkAt[id] = url
      else if (formats?.get(id, sn)?.['hyperlink']) linkAt[id] = null
    }
    if (tileable && destSel) {
      const d = destSel
      for (let r = d.r0; r <= d.r1; r++) {
        for (let c = d.c0; c <= d.c1; c++) {
          const dr = (r - d.r0) % srcRows
          const dc = (c - d.c0) % srcCols
          const row = grid[dr]
          if (!row) throw new Error('Clipboard tile row is missing')
          place(colLabel(c) + (r + 1), row[dc] ?? '', dr, dc)
        }
      }
    } else {
      grid.forEach((row, dr) =>
        row.forEach((val, dc) => {
          place(colLabel(anch.col + dc) + (anch.row + dr + 1), val, dr, dc)
        }),
      )
    }
    if (
      protection &&
      Object.keys(writes).some((id) => {
        const p = parseCellId(id)
        return p && protection.isProtected(p.row, p.col, sn)
      })
    ) {
      return { blocked: true }
    }
    await cells.overwrite(sn, writes)
    if (formats)
      for (const [id, url] of Object.entries(linkAt)) formats.set(id, { hyperlink: url }, sn)
    historyPush?.()
    return true
  }

  function hasData() {
    return !!_mode
  }
  function getMode() {
    return _mode
  }
  function getSourceSel() {
    return _mode ? _srcSel : null
  }
  function getSourceSheet() {
    return _mode ? _srcSheet : null
  }
  function getPivotBlob() {
    return _mode ? _pivot : null
  }
  function clear() {
    _data = _shown = _fmts = _vals = _mode = _srcSel = _srcSheet = _pivot = _ready = null
    _systemText = null
  }

  return {
    copy,
    cut,
    isStale,
    reorderDates,
    paste,
    pasteFromText,
    pasteFromHTML,
    measureTextPaste,
    measureHTMLPaste,
    hasData,
    getMode,
    getSourceSel,
    getSourceSheet,
    getPivotBlob,
    clear,
  }
}
