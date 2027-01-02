import { translate as __ } from '@/platform/translation'

import { SystemClipboardError } from '../../engine/clipboard.js'
import { isCanvasClipboardTarget } from '../../utils/clipboard-target.js'
import { showFailure } from './feedback'

export function useClipboard({
  clipboard,
  getGrid,
  canvasRef,
  formulaInputRef,
  gridWrapRef,
  readOnly,
  isOpening = () => false,
  holdEdit = /** @type {((run: () => void) => unknown) | null} */ (null),
  currentSheet,
  activeCell,
  clipboardHas,
  contextMenu,
  condFormat,
  history,
  isDirty,
  syncFlags,
  rectBlocked: _rectBlocked,
  flashProtected: _flashProtected,
  showInput: _showInputInFormulaBar,
  readInputs: _readInputs,
  pasteAffectedRects: _pasteAffectedRects,
  cutSourceElsewhere: _cutSourceElsewhere,
  captureFormatsRange: _captureFormatsRange,
  captureValidationRange: _captureValidationRange,
  diffRefs: _diffRefs,
  refitRowsFor,
  ownsKeyboard = () => true,
}) {
  function _canvasActive(action) {
    const selection = document.getSelection?.()
    return isCanvasClipboardTarget({
      activeEl: document.activeElement,
      canvasEl: canvasRef.value,
      formulaEl: formulaInputRef.value,
      gridWrap: gridWrapRef.value,
      editorRoot: gridWrapRef.value?.closest?.('.sn-root') ?? null,
      bodyEl: document.body,
      pageTextSelected: !!selection && !selection.isCollapsed && selection.toString() !== '',
      action,
      editing: getGrid()?.isEditing?.() ?? false,
    })
  }

  function _refocusGridIfIdle() {
    if (document.visibilityState === 'hidden') return
    const ae = document.activeElement
    if (ae && ae !== document.body) return
    canvasRef.value?.focus()
  }
  function onDocCopy(e) {
    if (!ownsKeyboard() || !_canvasActive('copy')) return
    e.preventDefault()
    const src = getGrid().getSelection()
    clipboard
      .copy(src)
      .catch((err) =>
        showFailure(
          err instanceof SystemClipboardError
            ? __('Copied in this sheet only')
            : __("Couldn't copy"),
          err,
        ),
      )
    clipboardHas.value = true
    getGrid().setMarchingAnts(src)
  }
  function onDocCut(e) {
    if (!ownsKeyboard() || !_canvasActive('cut')) return
    if (readOnly.value) return

    e.preventDefault()
    const src = getGrid().getSelection()
    const sn = currentSheet.value
    if (_rectBlocked(src, sn)) return
    clipboard
      .cut(src)
      .catch((err) =>
        showFailure(
          err instanceof SystemClipboardError ? __('Cut in this sheet only') : __("Couldn't cut"),
          err,
        ),
      )
    clipboardHas.value = true
    getGrid().setMarchingAnts(src)
  }
  function keptPaste(e) {
    const kept = new Map(
      ['text/plain', 'text/html'].map((type) => [type, e.clipboardData?.getData(type) ?? '']),
    )
    return { clipboardData: { getData: (type) => kept.get(type) ?? '' } }
  }

  function onDocPaste(e) {
    if (!ownsKeyboard() || !_canvasActive('paste')) return
    if (readOnly.value && !(holdEdit && isOpening())) return
    e.preventDefault()
    if (!readOnly.value) return _pasteFrom(e)
    const kept = keptPaste(e)
    holdEdit(() => void _pasteFrom(kept))
  }

  async function _pasteFrom(e) {
    const destSel = getGrid().getSelection()
    const sn = currentSheet.value

    if (clipboard.isStale(e.clipboardData?.getData('text/plain'))) {
      clipboard.clear()
      clipboardHas.value = false
      getGrid().setMarchingAnts(null)
    }

    if (clipboard.hasData() && clipboard.getPivotBlob?.()) {
      if (_rectBlocked(destSel, sn)) return
      await clipboard.paste(activeCell.value, () => {}, 'all', destSel)
      clipboardHas.value = clipboard.hasData()
      getGrid().setMarchingAnts(null)
      _showInputInFormulaBar(activeCell.value)
      history.push()
      isDirty.value = true
      return
    }

    const html = clipboard.hasData() ? null : e.clipboardData?.getData('text/html')
    const text = clipboard.hasData() ? null : e.clipboardData?.getData('text/plain')

    const externalRect = clipboard.hasData()
      ? null
      : (clipboard.measureHTMLPaste(html, activeCell.value, destSel) ??
        clipboard.measureTextPaste(text, activeCell.value, destSel))

    const rects = _pasteAffectedRects(destSel)
    if (externalRect) rects.push(externalRect)
    const before = Object.assign({}, ...(await Promise.all(rects.map((r) => _readInputs(r, sn)))))
    const cutSrc = _cutSourceElsewhere(sn)
    const srcBefore = cutSrc && (await _readInputs(cutSrc.rect, cutSrc.sheet))
    const beforeFmt = Object.assign({}, ...rects.map((r) => _captureFormatsRange(r, sn)))
    const beforeVal = Object.assign({}, ...rects.map((r) => _captureValidationRange(r, sn)))
    const cfBefore = condFormat?.getRules?.(sn)?.length ?? 0
    const wasCut = clipboard.getMode?.() === 'cut'
    let pasted = false
    if (clipboard.hasData()) {
      if ((await clipboard.paste(activeCell.value, () => {}, 'all', destSel))?.blocked) {
        _flashProtected(sn)
        return
      }
      pasted = true
    } else {
      const htmlRes = html
        ? await clipboard.pasteFromHTML(html, activeCell.value, () => {}, destSel)
        : false
      if (htmlRes?.blocked) {
        _flashProtected(sn)
        return
      }
      if (htmlRes) {
        pasted = true
      } else if (text) {
        if ((await clipboard.pasteFromText(text, activeCell.value, () => {}, destSel))?.blocked) {
          _flashProtected(sn)
          return
        }
        pasted = true
      }
    }
    clipboardHas.value = clipboard.hasData()
    getGrid().setMarchingAnts(null)
    if (pasted) {
      getGrid()?.render?.()
      const after = Object.assign({}, ...(await Promise.all(rects.map((r) => _readInputs(r, sn)))))
      const source = cutSrc && {
        sheet: cutSrc.sheet,
        before: srcBefore,
        after: await _readInputs(cutSrc.rect, cutSrc.sheet),
      }
      _showInputInFormulaBar(activeCell.value)
      const afterFmt = Object.assign({}, ...rects.map((r) => _captureFormatsRange(r, sn)))
      const afterVal = Object.assign({}, ...rects.map((r) => _captureValidationRange(r, sn)))
      const cfAfter = condFormat?.getRules?.(sn)?.length ?? 0
      const refs = _diffRefs(before, after)
      const rowH = refitRowsFor?.(sn, after)
      if (refs.length || cfBefore !== cfAfter || wasCut) {
        _pushPasteHistory({
          opType: 'paste',
          subSheet: sn,
          cellRefs: refs,
          before,
          after,
          beforeFormats: beforeFmt,
          afterFormats: afterFmt,
          beforeValidation: beforeVal,
          afterValidation: afterVal,
          cfChanged: cfBefore !== cfAfter,
          ...(source && { source }),
          ...(rowH && { beforeRowH: rowH.before, afterRowH: rowH.after }),
        })
        syncFlags()
      }
      isDirty.value = true
    }
  }

  async function doPasteSpecial(kind) {
    contextMenu.open = false
    if (!clipboard.hasData()) return
    const destSel = getGrid().getSelection()
    const sn = currentSheet.value
    const rects = _pasteAffectedRects(destSel)
    const before = Object.assign({}, ...(await Promise.all(rects.map((r) => _readInputs(r, sn)))))
    const cutSrc = _cutSourceElsewhere(sn)
    const srcBefore = cutSrc && (await _readInputs(cutSrc.rect, cutSrc.sheet))
    const beforeFmt = Object.assign({}, ...rects.map((r) => _captureFormatsRange(r, sn)))
    const beforeVal = Object.assign({}, ...rects.map((r) => _captureValidationRange(r, sn)))
    const cfBefore = condFormat?.getRules?.(sn)?.length ?? 0
    const wasCut = clipboard.getMode?.() === 'cut'
    if ((await clipboard.paste(activeCell.value, () => {}, kind, destSel))?.blocked) {
      _flashProtected(sn)
      return
    }
    getGrid()?.render?.()
    clipboardHas.value = clipboard.hasData()
    getGrid()?.setMarchingAnts(null)
    const after = Object.assign({}, ...(await Promise.all(rects.map((r) => _readInputs(r, sn)))))
    const source = cutSrc && {
      sheet: cutSrc.sheet,
      before: srcBefore,
      after: await _readInputs(cutSrc.rect, cutSrc.sheet),
    }
    _showInputInFormulaBar(activeCell.value)
    const afterFmt = Object.assign({}, ...rects.map((r) => _captureFormatsRange(r, sn)))
    const afterVal = Object.assign({}, ...rects.map((r) => _captureValidationRange(r, sn)))
    const cfAfter = condFormat?.getRules?.(sn)?.length ?? 0
    const refs = _diffRefs(before, after)
    const rowH = refitRowsFor?.(sn, after)
    if (refs.length || cfBefore !== cfAfter || wasCut) {
      _pushPasteHistory({
        opType: 'paste',
        subSheet: sn,
        cellRefs: refs,
        before,
        after,
        beforeFormats: beforeFmt,
        afterFormats: afterFmt,
        beforeValidation: beforeVal,
        afterValidation: afterVal,
        cfChanged: cfBefore !== cfAfter,
        ...(source && { source }),
        ...(rowH && { beforeRowH: rowH.before, afterRowH: rowH.after }),
      })
      syncFlags()
    }
    isDirty.value = true
  }

  function _pushPasteHistory(op) {
    if (op.cfChanged) {
      history.push()
      return
    }
    history.pushOp(op)
  }

  return {
    refocusGridIfIdle: _refocusGridIfIdle,
    onDocCopy,
    onDocCut,
    onDocPaste,
    doPasteSpecial,
  }
}
