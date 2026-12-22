import { cellId, colLabel } from '../../utils/cells.js'
import { isRefToggle, toggleRefAt } from '../../utils/formula-ref-toggle.js'
import type { Cell, Selection, SelRange } from '../selection.js'
import type { Editor, LeaveMove } from './editor.js'
import {
  isFormulaBar,
  isPickToggle,
  isRefInput,
  type PickInput,
  type RangePicker,
} from './range-picker.js'

export interface KeyboardHost {
  onSelect?(label: string): void
  onCommit?(id: string, value: string): void
  onBatchCommit?(cells: { id: string; value: string }[]): void
  onBlockedEdit?(): void
  onHyperlinkClick?(url: string): void
}

export interface KeyboardOptions {
  canvas: HTMLElement
  editorElement: HTMLElement
  picker: Pick<
    RangePicker,
    'target' | 'isKeyPicking' | 'keyStart' | 'keyMove' | 'keyCommit' | 'keyCancel'
  >
  editor: Pick<Editor, 'open'>
  sel: Selection
  host: KeyboardHost
  totalRows(): number
  totalCols(): number
  canEdit(): boolean
  rangeEditable(r0: number, c0: number, r1: number, c1: number): boolean
  moveSel(r: number, c: number): void
  stepSel(r: number, c: number): void
  moveFrom(): Cell
  extendSel(r: number, c: number): void
  setSelRange(range: SelRange): void
  jumpEdge(r: number, c: number, dr: number, dc: number): Cell
  lastUsedCell(): Cell
  hasValue(r: number, c: number): boolean
  hyperlinkAt?(r: number, c: number): string | undefined
  skipHiddenRow(r: number, dr: number): number
  skipHiddenCol(c: number, dc: number): number
  pageRows(): number
  reveal(r: number, c: number): void
  onMac(): boolean
  editValue(r: number, c: number): string
  forgetCells(ids: readonly string[]): void
  render(): void
}

export interface Keyboard {
  afterEdit(move: LeaveMove): void
  resetTabAnchor(): void
  destroy(): void
}

const BORDER_DIGITS = new Set([
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
])

function isBorderKey(e: KeyboardEvent): boolean {
  return e.altKey && e.shiftKey && BORDER_DIGITS.has(e.code)
}

function isAltCommand(e: KeyboardEvent, mac: boolean): boolean {
  if (!e.altKey || e.ctrlKey || e.metaKey) return false
  if (e.shiftKey && e.code === 'KeyS') return true
  return !mac && !e.getModifierState('AltGraph')
}

const ARROWS = new Map<string, readonly [number, number]>(
  Object.entries({
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  }),
)

export function createKeyboard(o: KeyboardOptions): Keyboard {
  const { canvas, picker, sel: S, host } = o
  let tabAnchorCol: number | null = null
  let barPicking: PickInput | null = null

  function afterEdit(move: LeaveMove): void {
    const { r, c } = o.moveFrom()
    if (move.kind === 'arrow') {
      o.stepSel(r + move.dr, c + move.dc)
    } else if (move.kind === 'enter') {
      const col = tabAnchorCol ?? c
      tabAnchorCol = null
      o.stepSel(r + 1, col)
    } else {
      if (tabAnchorCol === null) tabAnchorCol = c
      o.stepSel(r, move.back ? c - 1 : c + 1)
    }
  }

  function selectAll(): void {
    const last = o.lastUsedCell()
    const hasData = last.r > 0 || last.c > 0 || o.hasValue(0, 0)
    const cur = S.range()
    const onData = hasData && cur.r0 === 0 && cur.c0 === 0 && cur.r1 === last.r && cur.c1 === last.c
    if (!hasData || onData)
      o.setSelRange({ r0: 0, c0: 0, r1: o.totalRows() - 1, c1: o.totalCols() - 1, mode: 'all' })
    else o.setSelRange({ r0: 0, c0: 0, r1: last.r, c1: last.c, mode: 'cell' })
  }

  function clearSelection(): void {
    if (!o.canEdit()) return
    const { r0, c0, r1, c1 } = S.range()
    if (!o.rangeEditable(r0, c0, r1, c1)) {
      host.onBlockedEdit?.()
      return
    }
    if (r0 === r1 && c0 === c1) {
      host.onCommit?.(cellId(S.anchor.r, S.anchor.c), '')
      return
    }
    const cells: { id: string; value: string }[] = []
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) cells.push({ id: cellId(r, c), value: '' })
    host.onBatchCommit?.(cells)
    o.forgetCells(cells.map((x) => x.id))
    o.render()
  }

  function selectLines(e: KeyboardEvent, mod: boolean): boolean {
    const { r, c } = S.anchor
    const { r: er, c: ec } = S.head
    if (mod && e.shiftKey) {
      S.mode = 'all'
      S.anchor = { r: 0, c: 0 }
      S.head = { r: o.totalRows() - 1, c: o.totalCols() - 1 }
      o.render()
      host.onSelect?.('A1')
    } else if (mod) {
      S.mode = 'col'
      S.anchor = { r, c }
      S.head = { r, c: ec }
      o.render()
      host.onSelect?.(colLabel(Math.min(c, ec)) + ':' + colLabel(Math.max(c, ec)))
    } else if (e.shiftKey) {
      S.mode = 'row'
      S.anchor = { r, c }
      S.head = { r: er, c }
      o.render()
      host.onSelect?.(`${Math.min(r, er) + 1}:${Math.max(r, er) + 1}`)
    } else {
      return false
    }
    e.preventDefault()
    return true
  }

  function onGridKey(e: KeyboardEvent): void {
    const { r, c } = o.moveFrom()
    const { r: er, c: ec } = S.head
    const mod = e.ctrlKey || e.metaKey
    const arrow = ARROWS.get(e.key)
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown'
    if (vertical && e.altKey && !e.shiftKey && !mod) return
    if (o.onMac() && e.metaKey && e.shiftKey && (e.key === 'PageDown' || e.key === 'PageUp')) return

    if (mod && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault()
      selectAll()
      return
    }

    if (mod && arrow) {
      e.preventDefault()
      tabAnchorCol = null
      const [dr, dc] = arrow
      if (e.shiftKey) {
        const t = o.jumpEdge(er, ec, dr, dc)
        o.extendSel(t.r, t.c)
      } else {
        const t = o.jumpEdge(r, c, dr, dc)
        o.stepSel(t.r, t.c)
      }
      return
    }

    if (mod && e.key === 'Home') {
      e.preventDefault()
      if (e.shiftKey) o.extendSel(0, 0)
      else o.moveSel(0, 0)
      return
    }
    if (mod && e.key === 'End') {
      e.preventDefault()
      const last = o.lastUsedCell()
      if (e.shiftKey) o.extendSel(last.r, last.c)
      else o.moveSel(last.r, last.c)
      return
    }

    if (e.shiftKey && !mod && arrow) {
      e.preventDefault()
      tabAnchorCol = null
      o.extendSel(er + arrow[0], ec + arrow[1])
      return
    }

    if (e.key === 'F2') {
      e.preventDefault()
      o.editor.open(o.editValue(r, c), 'edit')
      return
    }

    if (mod && e.key === 'Backspace') {
      e.preventDefault()
      o.reveal(r, c)
      o.render()
      return
    }

    if (e.key === 'Delete' && e.shiftKey && !mod && !o.onMac()) return

    if ((e.key === 'Delete' || e.key === 'Backspace') && !mod) {
      e.preventDefault()
      clearSelection()
      return
    }

    if ((e.code === 'Space' || e.key === ' ') && selectLines(e, mod)) return

    if (!mod && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault()
      tabAnchorCol = null
      const col = e.key === 'Home' ? 0 : o.lastUsedCell().c
      if (e.shiftKey) o.extendSel(er, col)
      else o.moveSel(r, col)
      return
    }

    if (!e.ctrlKey && (e.key === 'PageDown' || e.key === 'PageUp')) {
      e.preventDefault()
      tabAnchorCol = null
      const dir = e.key === 'PageDown' ? 1 : -1
      const target = o.skipHiddenRow((e.shiftKey ? er : r) + dir * o.pageRows(), dir)
      if (e.shiftKey) o.extendSel(target, ec)
      else o.stepSel(target, c)
      return
    }

    if (e.key.length === 1 && !mod && !isBorderKey(e) && !isAltCommand(e, o.onMac())) {
      e.preventDefault()
      o.editor.open(e.key)
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      if (tabAnchorCol === null) tabAnchorCol = c
      const dc = e.shiftKey ? -1 : 1
      o.stepSel(r, o.skipHiddenCol(c + dc, dc))
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.altKey && (o.onMac() || !e.getModifierState('AltGraph'))) {
        const url = o.hyperlinkAt?.(r, c)
        if (url) {
          host.onHyperlinkClick?.(url)
          return
        }
      }
      const { r0, c0, r1, c1 } = S.range()
      if (r0 === r1 && c0 === c1 && !e.shiftKey && !mod && !e.altKey && o.canEdit()) {
        o.editor.open(o.editValue(r, c), 'edit')
        return
      }
      const col = tabAnchorCol ?? c
      tabAnchorCol = null
      const dr = e.shiftKey ? -1 : 1
      o.stepSel(o.skipHiddenRow(r + dr, dr), col)
      return
    }

    if (arrow) {
      e.preventDefault()
      tabAnchorCol = null
      const [dr, dc] = arrow
      const tr = dr !== 0 ? o.skipHiddenRow(r + dr, dr) : r
      const tc = dc !== 0 ? o.skipHiddenCol(c + dc, dc) : c
      o.stepSel(tr, tc)
    }
  }

  function onFormulaBarKey(e: KeyboardEvent): void {
    if (e.target === o.editorElement) return
    const t = e.target
    if (isPickToggle(e) && isRefInput(t) && !t.readOnly && t.value.startsWith('=')) {
      e.preventDefault()
      if (barPicking === t && picker.isKeyPicking(t)) picker.keyCommit()
      barPicking = barPicking === t ? null : t
      return
    }
    if (isRefToggle(e) && isFormulaBar(t) && !t.readOnly) {
      if (picker.isKeyPicking(t)) picker.keyCommit()
      const toggled = toggleRefAt(t.value, t.selectionEnd ?? t.value.length)
      if (!toggled) return
      e.preventDefault()
      t.value = toggled.value
      t.setSelectionRange(toggled.caret, toggled.caret)
      t.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    const target = picker.target()
    if (!target) return
    if (e.key === 'Home' || e.key === 'End') return
    const arrow = ARROWS.get(e.key)

    if (picker.isKeyPicking(target)) {
      if (arrow) {
        e.preventDefault()
        e.stopPropagation()
        picker.keyMove(arrow[0], arrow[1], e.shiftKey, e.ctrlKey || e.metaKey)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        picker.keyCancel()
        return
      }
      picker.keyCommit()
      return
    }

    if (arrow && barPicking === target) {
      e.preventDefault()
      e.stopPropagation()
      picker.keyStart(target, arrow[0], arrow[1], e.shiftKey)
    }
  }

  function endBarPicking(e: Event): void {
    if (e.target !== barPicking) return
    if (barPicking && picker.isKeyPicking(barPicking)) picker.keyCommit()
    barPicking = null
  }

  canvas.addEventListener('keydown', onGridKey)
  document.addEventListener('keydown', onFormulaBarKey, true)
  document.addEventListener('mousedown', endBarPicking, true)
  document.addEventListener('focusout', endBarPicking, true)

  return {
    afterEdit,
    resetTabAnchor: () => {
      tabAnchorCol = null
    },
    destroy: () => {
      barPicking = null
      document.removeEventListener('keydown', onFormulaBarKey, true)
      document.removeEventListener('mousedown', endBarPicking, true)
      document.removeEventListener('focusout', endBarPicking, true)
    },
  }
}
