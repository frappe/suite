import { autoCloseKey } from '../../utils/formula-autoclose.js'
import { isRefToggle, toggleRefAt } from '../../utils/formula-ref-toggle.js'
import type { CellBox } from '../painters/cell-text-box.js'
import type { Cell } from '../selection.js'
import type { CellFormat } from '../types.js'
import type { Autocomplete } from './autocomplete.js'
import { canInsertRef, isPickToggle, type RangePicker } from './range-picker.js'

export type EditMode = 'enter' | 'edit'

export type LeaveMove =
  { kind: 'arrow'; dr: number; dc: number } | { kind: 'enter' } | { kind: 'tab'; back: boolean }

export interface EditorFormat extends CellFormat {
  drawnAlign?: string
  iconInset?: number
  rightInset?: number
}

export interface EditorOverlay {
  el: HTMLTextAreaElement
  position(x: number, y: number, w: number, h: number, fmt: EditorFormat, zoom: number): void
  show(value: string): void
  hide(): void
  getValue(): string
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
  cellRect(r: number, c: number): CellBox
  formatAt(r: number, c: number): EditorFormat
  getZoom(): number
  canEdit(): boolean
  isCellEditable(r: number, c: number): boolean
  onBlockedEdit(): void
  collapseSelection(): void
  ensureVisible(r: number, c: number): void
  onInput(value: string): void
  onCommit(value: string, isTypedOver: boolean): void
  hasFinalValue(r: number, c: number): boolean
  onCancel(): void
  leave(move: LeaveMove): void
  focusGrid(): void
  render(): void
}

export interface Editor {
  open(value: string, mode?: EditMode): void
  commit(keepShown?: boolean): void
  isOpen(): boolean
  value(): string
  retype(value: string): void
  reposition(): void
  afterRender(): void
  releaseOverlay(): void
  dispose(): void
}

const HOLD_LIMIT_MS = 200

export const CELL_EDIT_TOOLS = 'data-cell-edit-tools'
const TOOLS = `[${CELL_EDIT_TOOLS}]`
const POPUP = '[data-reka-popper-content-wrapper]'

function isTextField(el: Element): boolean {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  )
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
  let shown: EditorFormat = {}
  let held: { cell: Cell; timer: ReturnType<typeof setTimeout> } | null = null
  let toolsHeld = false
  let parked = false

  function reposition(): void {
    const cell = open ? o.activeCell() : held?.cell
    if (!cell) return
    const { r, c } = cell
    const rect = o.cellRect(r, c)
    if (open) {
      const fmt = o.formatAt(r, c)
      const align = fmt.align || (keepsDrawnAlign && fmt.drawnAlign) || undefined
      shown = align ? { ...fmt, align } : fmt
    }
    o.overlay.position(rect.x, rect.y, rect.w, rect.h, shown, o.getZoom())
  }

  function holdOverlay(): void {
    el.style.pointerEvents = 'none'
    held = { cell: { ...o.activeCell() }, timer: setTimeout(releaseOverlay, HOLD_LIMIT_MS) }
  }

  function dropHold(): void {
    if (!held) return
    clearTimeout(held.timer)
    held = null
    el.style.pointerEvents = ''
  }

  function releaseOverlay(): void {
    if (!held) return
    dropHold()
    o.overlay.hide()
  }

  function afterRender(): void {
    if (held && o.hasFinalValue(held.cell.r, held.cell.c)) releaseOverlay()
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
    dropHold()
    open = true
    unpark()
    reposition()
    o.overlay.show(value)
    o.onInput(value)
    o.render()
  }

  function commit(keepShown = true): void {
    if (!open) return
    unpark()
    o.autocomplete.hide()
    open = false
    const value = o.overlay.getValue()
    o.picker.clear()
    if (keepShown) holdOverlay()
    else o.overlay.hide()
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
    if (isRefToggle(e)) {
      if (o.picker.isKeyPicking()) o.picker.keyCommit()
      const toggled = toggleRefAt(el.value, el.selectionEnd)
      if (!toggled) return
      e.preventDefault()
      setText(toggled.value, toggled.caret)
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
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) {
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
      unpark()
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

  function commitOnLeave(): void {
    if (!open) return
    unpark()
    o.autocomplete.hide()
    open = false
    const value = o.overlay.getValue()
    holdOverlay()
    o.onCommit(value, isTypedOver)
    o.render()
  }

  function keepsEdit(next: EventTarget | null): boolean {
    if (!(next instanceof Element)) return false
    return !!next.closest(TOOLS) || (toolsHeld && !!next.closest(POPUP))
  }

  function unpark(): void {
    toolsHeld = false
    parked = false
  }

  function resume(): void {
    parked = false
    el.focus({ preventScroll: true })
  }

  function onPointerDown(e: Event): void {
    if (!open || e.target === el || !(e.target instanceof Element)) return
    toolsHeld = !!e.target.closest(TOOLS) || (toolsHeld && !!e.target.closest(POPUP))
  }

  function onFocusIn(e: FocusEvent): void {
    if (!parked || !(e.target instanceof Element)) return
    if (e.target === el) {
      parked = false
      return
    }
    if (!keepsEdit(e.target)) commitOnLeave()
    else if (!e.target.closest(POPUP) && !isTextField(e.target)) resume()
  }

  function onFocusOut(e: FocusEvent): void {
    if (!parked || e.relatedTarget) return
    setTimeout(() => {
      const now = document.activeElement
      if (parked && (!now || now === document.body)) resume()
    })
  }

  el.addEventListener('blur', (e) => {
    if (!open) return
    if (keepsEdit(e.relatedTarget)) {
      parked = true
      return
    }
    commitOnLeave()
  })

  const doc = el.ownerDocument
  doc.addEventListener('pointerdown', onPointerDown, true)
  doc.addEventListener('focusin', onFocusIn)
  doc.addEventListener('focusout', onFocusOut)

  function dispose(): void {
    doc.removeEventListener('pointerdown', onPointerDown, true)
    doc.removeEventListener('focusin', onFocusIn)
    doc.removeEventListener('focusout', onFocusOut)
  }

  return {
    open: openEditor,
    commit,
    isOpen: () => open,
    value: () => o.overlay.getValue(),
    retype,
    reposition,
    afterRender,
    releaseOverlay,
    dispose,
  }
}
