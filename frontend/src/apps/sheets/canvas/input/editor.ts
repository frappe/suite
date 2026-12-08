import { autoCloseKey } from '../../utils/formula-autoclose.js'
import type { Cell } from '../selection.js'
import type { CellFormat } from '../types.js'
import type { Autocomplete } from './autocomplete.js'
import { canInsertRef, isPickToggle, type RangePicker } from './range-picker.js'

export type EditMode = 'enter' | 'edit'

export type LeaveMove =
  { kind: 'arrow'; dr: number; dc: number } | { kind: 'enter' } | { kind: 'tab'; back: boolean }

export interface EditorFormat extends CellFormat {
  align?: string
  autoAlign?: string
  insetLeft?: number
  insetRight?: number
}

export interface EditorOverlay {
  el: HTMLTextAreaElement
  position(x: number, y: number, w: number, h: number, fmt: EditorFormat, zoom: number): void
  show(value: string): void
  hide(): void
  getValue(): string
}

export interface CellRect {
  x: number
  y: number
  w: number
  h: number
}

export interface EditorOptions {
  overlay: EditorOverlay
  picker: Pick<
    RangePicker,
    'isKeyPicking' | 'keyStart' | 'keyMove' | 'keyCommit' | 'keyCancel' | 'clear'
  >
  autocomplete: Pick<Autocomplete, 'update' | 'hide' | 'handleKey'>
  activeCell(): Cell
  selectMaster(): void
  cellRect(r: number, c: number): CellRect
  formatAt(r: number, c: number): EditorFormat
  getZoom(): number
  canEdit(): boolean
  isCellEditable(r: number, c: number): boolean
  onBlockedEdit(): void
  collapseSelection(): void
  ensureVisible(r: number, c: number): void
  onInput(value: string): void
  onCommit(value: string, isTypedOver: boolean): void
  onCancel(): void
  leave(move: LeaveMove): void
  focusGrid(): void
  render(): void
}

export interface Editor {
  open(value: string, mode?: EditMode): void
  commit(): void
  isOpen(): boolean
  value(): string
  retype(value: string): void
  reposition(): void
}

const ARROWS = new Map<string, readonly [number, number]>(
  Object.entries({
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  }),
)

export function createEditor(o: EditorOptions): Editor {
  const el = o.overlay.el
  let open = false
  let mode: EditMode = 'enter'
  let keepsDrawnAlign = false
  let isTypedOver = false

  function reposition(): void {
    if (!open) return
    const { r, c } = o.activeCell()
    const z = o.getZoom()
    const rect = o.cellRect(r, c)
    const fmt = o.formatAt(r, c)
    const align = fmt.align || (keepsDrawnAlign && fmt.autoAlign) || undefined
    const shown = align ? { ...fmt, align } : fmt
    o.overlay.position(rect.x, rect.y, rect.w, rect.h, shown, z)
  }

  function openEditor(value: string, m: EditMode = 'enter'): void {
    if (!o.canEdit()) return
    o.selectMaster()
    const { r, c } = o.activeCell()
    if (!o.isCellEditable(r, c)) {
      o.onBlockedEdit()
      return
    }
    mode = m
    isTypedOver = m === 'enter'
    keepsDrawnAlign = m === 'edit' && !value.startsWith('=')
    o.collapseSelection()
    o.ensureVisible(r, c)
    open = true
    reposition()
    o.overlay.show(value)
    o.onInput(value)
    o.render()
  }

  function commit(): void {
    if (!open) return
    o.autocomplete.hide()
    open = false
    const value = o.overlay.getValue()
    o.overlay.hide()
    o.picker.clear()
    o.onCommit(value, isTypedOver)
  }

  function commitAndLeave(move: LeaveMove): void {
    commit()
    o.leave(move)
    o.focusGrid()
  }

  function setText(value: string, caret: number): void {
    el.value = value
    el.setSelectionRange(caret, caret)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function retype(value: string): void {
    if (!open) return
    const fromEnd = el.value.length - el.selectionEnd
    setText(value, Math.max(0, value.length - fromEnd))
  }

  function setMode(m: EditMode): void {
    if (m === 'edit' && o.picker.isKeyPicking()) o.picker.keyCommit()
    mode = m
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (o.autocomplete.handleKey(e)) return
    const closed = autoCloseKey(e.key, el.value, el.selectionStart, el.selectionEnd)
    if (closed) {
      e.preventDefault()
      if (o.picker.isKeyPicking()) o.picker.keyCommit()
      setText(closed.value, closed.caret)
      return
    }
    if (isPickToggle(e)) {
      e.preventDefault()
      setMode(mode === 'enter' ? 'edit' : 'enter')
      return
    }
    if (o.picker.isKeyPicking() && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      o.picker.keyCommit()
    }

    const arrow = ARROWS.get(e.key)
    if (mode === 'enter' && arrow) {
      const [dr, dc] = arrow
      if (o.picker.isKeyPicking()) {
        e.preventDefault()
        o.picker.keyMove(dr, dc, e.shiftKey, e.ctrlKey || e.metaKey)
        return
      }
      if (canInsertRef(el.value, el.selectionStart ?? el.value.length)) {
        e.preventDefault()
        o.picker.keyStart(el, dr, dc, e.shiftKey)
        return
      }
      if (el.value.startsWith('=')) return
      e.preventDefault()
      commitAndLeave({ kind: 'arrow', dr, dc })
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      if (o.picker.isKeyPicking()) o.picker.keyCommit()
      if (e.metaKey || e.ctrlKey || e.altKey) {
        const { selectionStart: s0, selectionEnd: s1, value } = el
        setText(value.slice(0, s0) + '\n' + value.slice(s1), s0 + 1)
        return
      }
      commitAndLeave({ kind: 'enter' })
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (o.picker.isKeyPicking()) o.picker.keyCommit()
      commitAndLeave({ kind: 'tab', back: e.shiftKey })
    } else if (e.key === 'Escape') {
      o.autocomplete.hide()
      if (o.picker.isKeyPicking()) {
        o.picker.keyCancel()
        return
      }
      open = false
      o.overlay.hide()
      o.picker.clear()
      o.render()
      o.focusGrid()
      o.onCancel()
    }
  }

  el.addEventListener('input', () => {
    const value = o.overlay.getValue()
    o.onInput(value)
    o.autocomplete.update(value, el.selectionStart)
  })

  el.addEventListener('keydown', onKeyDown)

  el.addEventListener('mousedown', () => {
    if (open) setMode('edit')
  })

  el.addEventListener('blur', () => {
    if (!open) return
    o.autocomplete.hide()
    open = false
    const value = o.overlay.getValue()
    o.overlay.hide()
    o.onCommit(value, isTypedOver)
    o.render()
  })

  return {
    open: openEditor,
    commit,
    isOpen: () => open,
    value: () => o.overlay.getValue(),
    retype,
    reposition,
  }
}
