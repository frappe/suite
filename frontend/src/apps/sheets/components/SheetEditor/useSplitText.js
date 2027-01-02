import { reactive } from 'vue'

import { translate as __ } from '@/platform/translation'

import { parseRow, resolveSeparator } from '../../engine/split-text.js'
import { cellId } from '../../utils/cells.js'
import { showFailure } from './feedback'

/**
 * Manages the Split Text to Columns feature: preview, apply, and cancel.
 *
 * The flow is:
 *   1. `doSplitTextToColumns` opens the popover and runs an immediate preview.
 *   2. `onSplitChoose` re-runs the preview each time the user picks a separator.
 *   3. `onSplitApply` commits the current preview to an op and closes.
 *   4. `onSplitCancel` (or Esc / outside-click) reverts to the original values.
 *
 * Previews are written to the cells as they are picked, so the user sees the
 * real result. The original inputs are read once (and widened when a later
 * separator overflows further right); each preview is the original with the
 * split tokens on top, written as one edit.
 *
 * @param {{
 *   readTyped:      (rect: object, sheetName: string) => Promise<{ inputs: Record<string, string>, typed: Record<string, string> }>,
 *   writeInputs:    (sheetName: string, map: Record<string, string>) => void,
 *   getGrid:        () => object | null,
 *   getGridWrap:    () => HTMLElement | null,
 *   contextMenu:    { open: boolean },
 *   currentSheet:   import('vue').Ref<string>,
 *   pushEditOp:     (sheetName: string, before: object, after: object, summary: string) => void,
 *   blockProtected: (rect: object, sheetName: string) => boolean,
 * }} deps
 */
export function useSplitText({
  readTyped,
  writeInputs,
  getGrid,
  getGridWrap,
  contextMenu,
  currentSheet,
  pushEditOp,
  blockProtected,
}) {
  const splitText = reactive({
    open: false,
    anchor: /** @type {{ x: number, y: number } | null} */ (null),
    range: null,
    choice: 'auto',
    original: null,
    source: null,
    writeRect: null,
    current: null,
  })
  let _previewSeq = 0

  function doSplitTextToColumns() {
    contextMenu.open = false
    const grid = getGrid()
    if (!grid) return
    const range = grid.getSelection()
    if (!range) return

    splitText.range = { ...range }
    splitText.choice = 'auto'
    splitText.original = null
    splitText.writeRect = null
    splitText.current = null

    const rect = grid.getCellRect?.(range.r0, range.c0)
    if (rect) {
      const POP_W = 248,
        POP_H = 340
      const wrap = getGridWrap?.()
      const wrapW = wrap?.offsetWidth ?? Infinity
      const wrapH = wrap?.offsetHeight ?? Infinity
      const ax = Math.min(rect.x, wrapW - POP_W - 4)
      const ay = rect.y + rect.height + POP_H > wrapH ? rect.y - POP_H : rect.y + rect.height
      splitText.anchor = { x: Math.max(0, ax), y: Math.max(0, ay) }
    } else {
      splitText.anchor = null
    }
    splitText.open = true

    _preview('auto')
  }

  function onSplitChoose(choice) {
    splitText.choice = typeof choice === 'string' ? choice : 'custom'
    _preview(choice)
  }

  function onSplitApply() {
    _previewSeq++
    if (splitText.open && splitText.original && splitText.current) {
      const n = Object.keys(splitText.current).filter(
        (id) => splitText.current[id] !== (splitText.original[id] ?? ''),
      ).length
      pushEditOp(
        currentSheet.value,
        { ...splitText.original },
        { ...splitText.current },
        `Split text into ${n} cell${n === 1 ? '' : 's'}`,
      )
    }
    _closeSplit()
  }

  function onSplitCancel() {
    _revertSplitPreview()
    _closeSplit()
  }

  function _closeSplit() {
    splitText.open = false
    splitText.range = null
    splitText.original = null
    splitText.writeRect = null
    splitText.current = null
  }

  function _revertSplitPreview() {
    _previewSeq++
    if (!splitText.original || !splitText.current) return
    writeInputs(currentSheet.value, { ...splitText.original })
    splitText.current = null
  }

  function _preview(choice) {
    _previewSplit(choice).catch((e) => showFailure(__("Couldn't preview the split"), e))
  }

  async function _previewSplit(choice) {
    if (!splitText.range) return
    const mine = ++_previewSeq
    const subSheetName = currentSheet.value
    const selectionRange = splitText.range

    if (!splitText.original) {
      const { inputs, typed } = await readTyped(selectionRange, subSheetName)
      if (mine !== _previewSeq) return
      splitText.original = typed
      splitText.source = inputs
      splitText.writeRect = { ...selectionRange }
    }

    const sourceCells = []
    for (let row = selectionRange.r0; row <= selectionRange.r1; row++) {
      for (let col = selectionRange.c0; col <= selectionRange.c1; col++) {
        const raw = splitText.source[cellId(row, col)] ?? ''
        sourceCells.push({ row, col, value: raw.startsWith('=') ? null : raw })
      }
    }

    const separator = resolveSeparator(
      sourceCells.flatMap((cell) => (cell.value != null ? [cell.value] : [])),
      choice,
    )

    const splits = sourceCells.map((cell) => ({
      ...cell,
      tokens: cell.value == null ? null : parseRow(cell.value, separator),
    }))

    let maximumColumn = selectionRange.c1
    for (const split of splits) {
      if (split.tokens) {
        maximumColumn = Math.max(maximumColumn, split.col + split.tokens.length - 1)
      }
    }
    const newRect = {
      r0: selectionRange.r0,
      r1: selectionRange.r1,
      c0: selectionRange.c0,
      c1: maximumColumn,
    }

    if (blockProtected?.(newRect, subSheetName)) {
      _revertSplitPreview()
      _closeSplit()
      return
    }

    if (newRect.c1 > splitText.writeRect.c1) {
      const extra = await readTyped(
        { r0: newRect.r0, r1: newRect.r1, c0: splitText.writeRect.c1 + 1, c1: newRect.c1 },
        subSheetName,
      )
      if (mine !== _previewSeq) return
      Object.assign(splitText.original, extra.typed)
      splitText.writeRect.c1 = newRect.c1
    }

    const next = { ...splitText.original }
    for (const split of splits) {
      if (split.tokens == null) continue
      if (split.tokens.length === 1 && split.tokens[0] === split.value) {
        const id = cellId(split.row, split.col)
        next[id] = splitText.original[id]
        continue
      }
      split.tokens.forEach((token, i) => {
        next[cellId(split.row, split.col + i)] = token != null ? String(token) : ''
      })
    }
    writeInputs(subSheetName, next)
    splitText.current = next
  }

  return {
    splitText,
    doSplitTextToColumns,
    onSplitChoose,
    onSplitApply,
    onSplitCancel,
    revertSplitPreview: _revertSplitPreview,
    closeSplit: _closeSplit,
  }
}
