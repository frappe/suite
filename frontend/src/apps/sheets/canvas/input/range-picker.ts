import type { Cell } from '../selection.js'

export interface PickRect {
  r0: number
  c0: number
  r1: number
  c1: number
}

export type PickInput = HTMLInputElement | HTMLTextAreaElement

export function isRefInput(el: unknown): el is PickInput {
  return (
    el instanceof HTMLInputElement ||
    (el instanceof HTMLTextAreaElement && el.dataset.refPick !== undefined)
  )
}

export function isFormulaBar(el: unknown): el is HTMLTextAreaElement {
  return el instanceof HTMLTextAreaElement && el.dataset.refPick !== undefined
}

export interface RangePickerOptions {
  activeElement(): Element | null
  editorElement: HTMLTextAreaElement
  editingCell(): Cell
  crossSheetName(): string | null
  colLabel(c: number): string
  totalRows(): number
  totalCols(): number
  skipHiddenRow(r: number, dr: number): number
  skipHiddenCol(c: number, dc: number): number
  resolveMaster(r: number, c: number): Cell
  jumpEdge(r: number, c: number, dr: number, dc: number): Cell
  scrollIntoView(r: number, c: number): void
  render(): void
}

const REF_BEFORE_CARET =
  /(?:'(?:[^']|'')*'!|[\p{Alphabetic}_][\p{Alphabetic}\p{N}_]*!)?(?:[A-Z]+\d+(?::[A-Z]*\d*)?|[A-Z]+:[A-Z]*\d*|\d+:\d*)$/iu

export function refReplaceStart(value: string, caret: number): number {
  const m = value.slice(0, caret).match(REF_BEFORE_CARET)
  return m ? caret - m[0].length : caret
}

export function canInsertRef(value: string, caret: number): boolean {
  if (!value.startsWith('=')) return false
  const before = value.slice(0, refReplaceStart(value, caret)).trimEnd()
  return /[=(,;+\-*/^&<>{]$/.test(before)
}

export function isPickToggle(e: KeyboardEvent): boolean {
  return e.key === 'F2' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey
}

export function sheetPrefix(name: string | null): string {
  if (!name) return ''
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return `${name}!`
  return `'${name.replace(/'/g, "''")}'!`
}

export function refForRange(
  r: PickRect,
  sheet: string | null,
  colLabel: (c: number) => string,
): string {
  const a = colLabel(r.c0) + (r.r0 + 1)
  const range = r.r0 === r.r1 && r.c0 === r.c1 ? a : `${a}:${colLabel(r.c1)}${r.r1 + 1}`
  return sheetPrefix(sheet) + range
}

export function writeRef(input: PickInput, refText: string, replaceStart: number): void {
  const caret = input.selectionStart ?? input.value.length
  input.value = input.value.slice(0, replaceStart) + refText + input.value.slice(caret)
  const pos = replaceStart + refText.length
  input.setSelectionRange(pos, pos)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const span = (a: Cell, b: Cell): PickRect => ({
  r0: Math.min(a.r, b.r),
  c0: Math.min(a.c, b.c),
  r1: Math.max(a.r, b.r),
  c1: Math.max(a.c, b.c),
})

interface Drag {
  anchor: Cell
  target: PickInput
}

interface KeyPick {
  target: PickInput
  anchor: Cell
  head: Cell
  insertStart: number
  insertEnd: number
  savedValue: string
  savedCaret: number
}

export interface RangePicker {
  readonly rect: PickRect | null
  target(): PickInput | null
  clear(): void
  dismissHighlight(): void

  pickColumn(input: PickInput, c: number): void
  pickRow(input: PickInput, r: number): void
  pickCell(input: PickInput, r: number, c: number, extend: boolean): void
  isDragging(): boolean
  dragTo(r: number, c: number): void
  endDrag(): void

  isKeyPicking(target?: PickInput): boolean
  keyStart(target: PickInput, dr: number, dc: number, extend: boolean): void
  keyMove(dr: number, dc: number, extend: boolean, toEdge: boolean): void
  keyCancel(): void
  keyCommit(): void

  showSuggestion(rect: PickRect): void
  dropSuggestion(): boolean
  acceptSuggestion(rect: PickRect): void
}

export function createRangePicker(o: RangePickerOptions): RangePicker {
  let rect: PickRect | null = null
  let drag: Drag | null = null
  let key: KeyPick | null = null
  let mouseAnchor: Cell | null = null
  let suggesting = false

  const ref = (r: PickRect) => refForRange(r, o.crossSheetName(), o.colLabel)
  const caretOf = (input: PickInput) => input.selectionStart ?? input.value.length

  function target(): PickInput | null {
    const el = o.activeElement()
    if (!isRefInput(el) && el !== o.editorElement) return null
    const input = isRefInput(el) ? el : o.editorElement
    if (key?.target === input) return input
    return canInsertRef(input.value, caretOf(input)) ? input : null
  }

  function clear(): void {
    if (!rect && !drag && !key) return
    rect = null
    drag = null
    key = null
    mouseAnchor = null
    suggesting = false
    o.render()
  }

  function pickWhole(input: PickInput, text: string, anchor: Cell, r: PickRect): void {
    writeRef(input, text, refReplaceStart(input.value, caretOf(input)))
    drag = { anchor, target: input }
    rect = r
    o.render()
  }

  function pickColumn(input: PickInput, c: number): void {
    const L = o.colLabel(c)
    pickWhole(
      input,
      `${sheetPrefix(o.crossSheetName())}${L}:${L}`,
      { r: 0, c },
      { r0: 0, c0: c, r1: o.totalRows() - 1, c1: c },
    )
  }

  function pickRow(input: PickInput, r: number): void {
    pickWhole(
      input,
      `${sheetPrefix(o.crossSheetName())}${r + 1}:${r + 1}`,
      { r, c: 0 },
      { r0: r, c0: 0, r1: r, c1: o.totalCols() - 1 },
    )
  }

  function pickCell(input: PickInput, r: number, c: number, extend: boolean): void {
    const start = refReplaceStart(input.value, caretOf(input))
    const anchor = extend && mouseAnchor ? mouseAnchor : { r, c }
    const next = span(anchor, { r, c })
    writeRef(input, ref(next), start)
    drag = { anchor, target: input }
    rect = next
    mouseAnchor = anchor
    key = null
    o.render()
  }

  function dragTo(r: number, c: number): void {
    if (!drag) return
    const next = span(drag.anchor, { r, c })
    writeRef(drag.target, ref(next), refReplaceStart(drag.target.value, caretOf(drag.target)))
    rect = next
    o.render()
  }

  function endDrag(): void {
    if (!drag) return
    const t = drag.target
    drag = null
    t.focus()
  }

  function keyRender(): void {
    if (!key) return
    const next = span(key.anchor, key.head)
    const text = ref(next)
    const v = key.target.value
    key.target.value = v.slice(0, key.insertStart) + text + v.slice(key.insertEnd)
    key.insertEnd = key.insertStart + text.length
    key.target.setSelectionRange(key.insertEnd, key.insertEnd)
    key.target.dispatchEvent(new Event('input', { bubbles: true }))
    rect = next
    o.scrollIntoView(key.head.r, key.head.c)
    o.render()
  }

  function clampTo(r: number, c: number): Cell {
    return {
      r: Math.max(0, Math.min(o.totalRows() - 1, r)),
      c: Math.max(0, Math.min(o.totalCols() - 1, c)),
    }
  }

  function keyStart(t: PickInput, dr: number, dc: number, extend: boolean): void {
    const savedCaret = caretOf(t)
    const savedValue = t.value
    let anchor: Cell, head: Cell, insertStart: number
    const insertEnd = savedCaret
    if (drag && drag.target === t && rect) {
      insertStart = Math.max(0, insertEnd - ref(rect).length)
      anchor = drag.anchor
      head = {
        r: (anchor.r === rect.r0 ? rect.r1 : rect.r0) + dr,
        c: (anchor.c === rect.c0 ? rect.c1 : rect.c0) + dc,
      }
    } else {
      insertStart = refReplaceStart(t.value, savedCaret)
      const at = o.editingCell()
      head = { r: at.r + dr, c: at.c + dc }
      anchor = head
    }
    head = clampTo(head.r, head.c)
    if (dr !== 0) head = { r: o.skipHiddenRow(head.r, dr), c: head.c }
    if (dc !== 0) head = { r: head.r, c: o.skipHiddenCol(head.c, dc) }
    head = o.resolveMaster(head.r, head.c)
    if (!extend) anchor = head
    key = { target: t, anchor, head, insertStart, insertEnd, savedValue, savedCaret }
    keyRender()
  }

  function keyMove(dr: number, dc: number, extend: boolean, toEdge: boolean): void {
    if (!key) return
    let next: Cell
    if (toEdge) {
      next = o.jumpEdge(key.head.r, key.head.c, dr, dc)
    } else {
      let r = key.head.r + dr,
        c = key.head.c + dc
      if (dr !== 0) r = o.skipHiddenRow(r, dr)
      if (dc !== 0) c = o.skipHiddenCol(c, dc)
      next = clampTo(r, c)
    }
    next = o.resolveMaster(next.r, next.c)
    if (!extend) key.anchor = next
    key.head = next
    keyRender()
  }

  function keyCancel(): void {
    if (!key) return
    const { target: t, savedValue, savedCaret } = key
    t.value = savedValue
    t.setSelectionRange(savedCaret, savedCaret)
    t.dispatchEvent(new Event('input', { bubbles: true }))
    key = null
    rect = null
    o.render()
  }

  function keyCommit(): void {
    key = null
  }

  return {
    get rect() {
      return rect
    },
    target,
    clear,
    dismissHighlight() {
      rect = null
    },
    pickColumn,
    pickRow,
    pickCell,
    isDragging: () => drag !== null,
    dragTo,
    endDrag,
    isKeyPicking: (t) => key !== null && (t === undefined || key.target === t),
    keyStart,
    keyMove,
    keyCancel,
    keyCommit,
    showSuggestion(r) {
      rect = r
      suggesting = true
    },
    dropSuggestion() {
      if (!suggesting) return false
      suggesting = false
      rect = null
      return true
    },
    acceptSuggestion(r) {
      rect = { ...r }
      mouseAnchor = { r: r.r0, c: r.c0 }
      suggesting = false
    },
  }
}
