import { translate as __ } from '@/platform/translation'

import { planFill } from '../../engine/fill-series.js'
import { inheritFormats, sureLook } from '../../engine/formula-format.js'
import { detectSeries } from '../../engine/patterns/index.js'
import { numFmtFromEngine } from '../../engine/xlsx-io.js'
import { cellId } from '../../utils/cells.js'
import { showFailure } from './feedback'

export function useFill({
  getGrid,
  currentSheet,
  formats,
  merge,
  validation,
  condFormat,
  history,
  isDirty,
  syncFlags,
  markEdited,
  readInputs: _readInputs,
  writeInputs: _writeInputs,
  captureFormatsRange: _captureFormatsRange,
  captureValidationRange: _captureValidationRange,
  diffRefs: _diffRefs,
  rectBlocked: _rectBlocked,
  refitRowsFor,
  readEngineFormats,
  hasTypedFormat,
  readTypedFormats,
  dateOrder = () => 'mdy',
}) {
  function _fillValidation(src, total, sn) {
    const srcRows = src.r1 - src.r0 + 1,
      srcCols = src.c1 - src.c0 + 1
    for (let r = total.r0; r <= total.r1; r++) {
      for (let c = total.c0; c <= total.c1; c++) {
        if (r >= src.r0 && r <= src.r1 && c >= src.c0 && c <= src.c1) continue
        const srcR = src.r0 + ((((r - src.r0) % srcRows) + srcRows) % srcRows)
        const srcC = src.c0 + ((((c - src.c0) % srcCols) + srcCols) % srcCols)
        const rule = validation.get(cellId(srcR, srcC), sn)
        if (rule) validation.set(cellId(r, c), rule, sn)
      }
    }
  }

  async function _runFill(src, total, mode) {
    const sheetName = currentSheet.value
    const fillBefore = await _readInputs(total, sheetName)
    const engineFmts = (await readEngineFormats?.(src, sheetName)) ?? {}
    const beforeFmt = _captureFormatsRange(total, sheetName)
    const beforeVal = _captureValidationRange(total, sheetName)
    const beforeMergeSnap = merge.snapshot?.()
    const cfBefore = condFormat?.getRules?.(sheetName)?.length ?? 0
    const writes = planFill(src, total, (r, c) => fillBefore[cellId(r, c)] ?? '', mode, dateOrder())
    const numberFormatOf = (id, tab) => formats.get(id, tab)?.numberFormat
    const look = await sureLook(
      writes,
      sheetName,
      { numberFormatOf, hasTypedFormat },
      readTypedFormats,
    )
    _writeInputs(sheetName, writes)
    _fillFormats(src, total, sheetName, engineFmts)
    inheritFormats(writes, sheetName, {
      ...look,
      setNumberFormat: (id, tab, numberFormat) => formats.set(id, { numberFormat }, tab),
    })
    _fillValidation(src, total, sheetName)
    condFormat.extendRulesToRange(src, total, sheetName)
    _fillMerges(src, total, sheetName)
    const fillAfter = { ...fillBefore, ...writes }
    const rowH = refitRowsFor?.(sheetName, fillAfter)
    const afterFmt = _captureFormatsRange(total, sheetName)
    const afterVal = _captureValidationRange(total, sheetName)
    const afterMergeSnap = merge.snapshot?.()
    const cfAfter = condFormat?.getRules?.(sheetName)?.length ?? 0
    const refs = _diffRefs(fillBefore, fillAfter)
    const mergeChanged = JSON.stringify(beforeMergeSnap) !== JSON.stringify(afterMergeSnap)
    const cfChanged = cfBefore !== cfAfter
    if (refs.length && !cfChanged) {
      const operation = {
        opType: 'fill',
        subSheet: sheetName,
        cellRefs: refs,
        before: fillBefore,
        after: fillAfter,
        beforeFormats: beforeFmt,
        afterFormats: afterFmt,
        beforeValidation: beforeVal,
        afterValidation: afterVal,
        ...(rowH && { beforeRowH: rowH.before, afterRowH: rowH.after }),
      }
      if (mergeChanged) {
        operation.beforeMerge = beforeMergeSnap
        operation.afterMerge = afterMergeSnap
      }
      history.pushOp(operation)
      syncFlags()
      isDirty.value = true
    } else {
      markEdited()
    }
  }
  function _fillMerges(src, total, sn) {
    const srcMerges = []
    for (let r = src.r0; r <= src.r1; r++) {
      for (let c = src.c0; c <= src.c1; c++) {
        const info = merge.getMasterInfo(cellId(r, c), sn)
        if (!info) continue
        if (r + info.rowSpan - 1 > src.r1) continue
        if (c + info.colSpan - 1 > src.c1) continue
        srcMerges.push({
          rOff: r - src.r0,
          cOff: c - src.c0,
          rowSpan: info.rowSpan,
          colSpan: info.colSpan,
        })
      }
    }
    if (!srcMerges.length) return
    const srcRows = src.r1 - src.r0 + 1,
      srcCols = src.c1 - src.c0 + 1
    const goDown = total.r1 > src.r1,
      goUp = total.r0 < src.r0
    const goRight = total.c1 > src.c1,
      goLeft = total.c0 < src.c0

    let workR0 = src.r0,
      workR1 = src.r1
    if (goDown || goUp) {
      const startR = goDown ? src.r1 + 1 : total.r0
      const endR = goDown ? total.r1 : src.r0 - 1
      for (let tileR0 = startR; tileR0 <= endR; tileR0 += srcRows) {
        for (const m of srcMerges) {
          const r0 = tileR0 + m.rOff
          const c0 = src.c0 + m.cOff
          const r1 = r0 + m.rowSpan - 1
          const c1 = c0 + m.colSpan - 1
          if (r1 > endR) continue
          merge.merge(r0, c0, r1, c1, sn)
        }
      }
      workR0 = Math.min(workR0, total.r0)
      workR1 = Math.max(workR1, total.r1)
    }
    if (goRight || goLeft) {
      const grownMerges = []
      for (let r = workR0; r <= workR1; r++) {
        for (let c = src.c0; c <= src.c1; c++) {
          const info = merge.getMasterInfo(cellId(r, c), sn)
          if (!info) continue
          if (r + info.rowSpan - 1 > workR1) continue
          if (c + info.colSpan - 1 > src.c1) continue
          grownMerges.push({
            rOff: r - workR0,
            cOff: c - src.c0,
            rowSpan: info.rowSpan,
            colSpan: info.colSpan,
          })
        }
      }
      const startC = goRight ? src.c1 + 1 : total.c0
      const endC = goRight ? total.c1 : src.c0 - 1
      for (let tileC0 = startC; tileC0 <= endC; tileC0 += srcCols) {
        for (const m of grownMerges) {
          const r0 = workR0 + m.rOff
          const c0 = tileC0 + m.cOff
          const r1 = r0 + m.rowSpan - 1
          const c1 = c0 + m.colSpan - 1
          if (c1 > endC) continue
          merge.merge(r0, c0, r1, c1, sn)
        }
      }
    }
  }
  function _fillFormats(src, total, sn, engineFmts = {}) {
    const srcRows = src.r1 - src.r0 + 1,
      srcCols = src.c1 - src.c0 + 1
    for (let r = total.r0; r <= total.r1; r++) {
      for (let c = total.c0; c <= total.c1; c++) {
        if (r >= src.r0 && r <= src.r1 && c >= src.c0 && c <= src.c1) continue
        const srcR = src.r0 + ((((r - src.r0) % srcRows) + srcRows) % srcRows)
        const srcC = src.c0 + ((((c - src.c0) % srcCols) + srcCols) % srcCols)
        let fmt = formats.get(cellId(srcR, srcC), sn)
        const engineFmt = numFmtFromEngine(engineFmts[cellId(srcR, srcC)])
        if (engineFmt && !fmt?.numberFormat) fmt = { ...fmt, numberFormat: engineFmt }
        if (fmt && Object.keys(fmt).length) formats.set(cellId(r, c), fmt, sn)
        else formats.clear(cellId(r, c), sn)
      }
    }
  }
  async function _previewSeriesKind(src) {
    const sn = currentSheet.value
    const sel = getGrid()?.getSelection()
    const goingDown = sel ? sel.r1 > src.r1 : false
    const goingRight = sel ? sel.c1 > src.c1 : false
    const sampleAlongCol = goingDown || !goingRight
    const inputs = await _readInputs(src, sn)
    const vals = []
    if (sampleAlongCol) {
      for (let r = src.r0; r <= src.r1; r++) vals.push(inputs[cellId(r, src.c0)])
    } else {
      for (let c = src.c0; c <= src.c1; c++) vals.push(inputs[cellId(src.r0, c)])
    }
    const series = detectSeries(
      vals.map((v) => (v == null ? '' : String(v))),
      dateOrder(),
    )
    return series ? series.kind : null
  }

  async function _fillFromHandle(src, total, withModifier) {
    const mode = withModifier ? ((await _previewSeriesKind(src)) ? 'copy' : 'series') : 'auto'
    await _runFill(src, total, mode)
  }

  async function _fillFromEdge(down) {
    if (!getGrid()) return
    const sel = getGrid().getSelection()
    const { r0, c0, r1, c1 } = sel
    if (down ? r1 <= r0 : c1 <= c0) return
    const dest = down ? { r0: r0 + 1, c0, r1, c1 } : { r0, c0: c0 + 1, r1, c1 }
    if (_rectBlocked(dest, currentSheet.value)) return
    const src = down ? { r0, c0, r1: r0, c1 } : { r0, c0, r1, c1: c0 }
    await _runFill(src, sel, 'copy')
  }
  function fillDown() {
    _fillFromEdge(true).catch((e) => showFailure(__("Couldn't fill the cells"), e))
  }
  function fillRight() {
    _fillFromEdge(false).catch((e) => showFailure(__("Couldn't fill the cells"), e))
  }

  return { fillFromHandle: _fillFromHandle, fillDown, fillRight }
}
