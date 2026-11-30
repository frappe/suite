import type { Editor, EditorEvents } from '@tiptap/core'
import type { ResolvedPos } from '@tiptap/pm/model'
import { cellAround, CellSelection, pointsAtCell } from '@tiptap/pm/tables'
import { useEventListener } from '@vueuse/core'
import { ref, shallowRef, watch, type Ref } from 'vue'

import { fitSelectionBox, unionBox, type Box } from './selectionRing'
import { TableShape } from './tableShape'

export type SelectionKind = 'caret' | 'cells' | 'row' | 'column'

export interface TableTarget {
  cell: number
  row: number
  column: number
  kind: SelectionKind | null
  cellCount: number
  isMerged: boolean
  hasHeaderRow: boolean
}

export interface TableBoxes {
  table: Box
  row: Box | null
  column: Box | null
  selection: Box | null
  windowRight: number
}

const MIN_COLUMN_SHOWN = 24

const REACH = { before: 12, after: 32 }

export function useTableTarget(
  editor: Ref<Editor | null | undefined>,
  layer: Ref<HTMLElement | null>,
  isHeld: () => boolean,
) {
  const target = ref<TableTarget | null>(null)
  const boxes = ref<TableBoxes | null>(null)
  const wrapper = shallowRef<HTMLElement | null>(null)
  let hovered: number | null = null
  let hoveredElement: Element | null = null

  function sync() {
    const instance = editor.value
    if (!instance || instance.isDestroyed || !instance.isEditable) return clear()
    if (hoveredElement?.isConnected) hovered = cellPosOf(instance, hoveredElement) ?? hovered
    const next = targetFrom(instance, hovered)
    if (!next) return clear()
    if (!isSameTarget(target.value, next)) target.value = next
    wrapper.value = wrapperOf(instance, next.cell)
    measure()
  }

  function measure() {
    const instance = editor.value
    const frame = wrapper.value
    const origin = layer.value?.getBoundingClientRect()
    const current = target.value
    if (!instance || !frame?.isConnected || !origin || !current) return clear()
    const cell = instance.view.nodeDOM(current.cell)
    if (!(cell instanceof HTMLElement)) return clear()
    const local = ({ left, top, width, height }: Box): Box => ({
      left: left - origin.left,
      top: top - origin.top,
      width,
      height,
    })

    const table = frame.getBoundingClientRect()
    const rowElement = cell.closest('tr')
    const cellRect = cell.getBoundingClientRect()
    const shownLeft = Math.max(cellRect.left, table.left)
    const shownRight = Math.min(
      cellRect.right,
      table.left + table.width,
      document.documentElement.clientWidth,
    )
    const shownWidth = shownRight - shownLeft
    const selected = unionBox(frame.querySelectorAll('.selectedCell'))
    if (selected) fitSelectionBox(frame, selected)

    boxes.value = {
      table: local(table),
      row: rowElement && local(rowElement.getBoundingClientRect()),
      column:
        shownWidth >= MIN_COLUMN_SHOWN
          ? local({ left: shownLeft, top: table.top, width: shownWidth, height: table.height })
          : null,
      selection: current.kind === 'cells' && selected ? local(selected) : null,
      windowRight: document.documentElement.clientWidth - origin.left,
    }
  }

  function clear() {
    target.value = null
    boxes.value = null
    wrapper.value = null
  }

  let isPending = false
  function schedule() {
    if (isPending) return
    isPending = true
    queueMicrotask(() => {
      isPending = false
      sync()
    })
  }

  function onPointerMove(event: PointerEvent) {
    const instance = editor.value
    if (!instance || instance.isDestroyed || isHeld()) return
    const element = event.target instanceof Element ? event.target : null
    if (!element || layer.value?.contains(element)) return
    const cell = element.closest('td, th')
    if (cell && instance.view.dom.contains(cell)) {
      const pos = cellPosOf(instance, cell)
      if (pos !== hovered) {
        hovered = pos
        hoveredElement = cell
        schedule()
      }
      return
    }
    if (hovered === null || isNearTable(event)) return
    hovered = null
    hoveredElement = null
    schedule()
  }

  function isNearTable(event: PointerEvent) {
    const table = wrapper.value?.getBoundingClientRect()
    if (!table) return false
    const { clientX: x, clientY: y } = event
    return (
      x >= table.left - REACH.before &&
      x <= table.right + REACH.after &&
      y >= table.top - REACH.before &&
      y <= table.bottom + REACH.after
    )
  }

  watch(
    editor,
    (instance, _previous, onCleanup) => {
      if (!instance) return
      const onTransaction = ({ transaction }: EditorEvents['transaction']) => {
        if (hovered !== null) hovered = transaction.mapping.map(hovered)
        schedule()
      }
      instance.on('transaction', onTransaction)
      onCleanup(() => instance.off('transaction', onTransaction))
    },
    { immediate: true },
  )

  watch(wrapper, (frame, _previous, onCleanup) => {
    if (!frame) return
    const observer = new ResizeObserver(schedule)
    observer.observe(frame)
    const table = frame.querySelector('table')
    if (table) observer.observe(table)
    onCleanup(() => observer.disconnect())
  })

  useEventListener(document, 'pointermove', onPointerMove, { capture: true, passive: true })
  useEventListener(document, 'scroll', schedule, { capture: true, passive: true })
  useEventListener(window, 'resize', schedule)

  return { target, boxes, wrapper, refresh: schedule }
}

function targetFrom(editor: Editor, hovered: number | null): TableTarget | null {
  const { doc } = editor.state
  const selected = selectionTarget(editor)
  if (selected && selected.cellCount > 1) return selected
  const $hovered = hovered === null ? null : doc.resolve(Math.min(hovered, doc.content.size))
  const base = $hovered && pointsAtCell($hovered) && cellBase($hovered)
  if (!base) return selected
  const isCaretHere = selected?.cell === base.cell
  return {
    ...base,
    kind: isCaretHere ? selected.kind : null,
    cellCount: isCaretHere ? selected.cellCount : 0,
  }
}

export function selectionTarget(editor: Editor): TableTarget | null {
  const { selection } = editor.state
  const $cell =
    selection instanceof CellSelection ? selection.$anchorCell : cellAround(selection.$from)
  const base = $cell && cellBase($cell)
  if (!base) return null
  if (!(selection instanceof CellSelection)) return { ...base, kind: 'caret', cellCount: 1 }
  const kind = selection.isRowSelection() ? 'row' : selection.isColSelection() ? 'column' : 'cells'
  return { ...base, kind, cellCount: selection.ranges.length }
}

function isSameTarget(a: TableTarget | null, b: TableTarget) {
  return (
    !!a &&
    a.cell === b.cell &&
    a.row === b.row &&
    a.column === b.column &&
    a.kind === b.kind &&
    a.cellCount === b.cellCount &&
    a.isMerged === b.isMerged &&
    a.hasHeaderRow === b.hasHeaderRow
  )
}

function cellBase($cell: ResolvedPos) {
  const shape = TableShape.around($cell)
  if (!shape) return null
  const cell = $cell.nodeAfter
  return {
    cell: $cell.pos,
    ...shape.cellIndex($cell.pos),
    isMerged: !!cell && (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1),
    hasHeaderRow: shape.headerRows > 0,
  }
}

function cellPosOf(editor: Editor, cell: Element): number | null {
  try {
    return cellAround(editor.state.doc.resolve(editor.view.posAtDOM(cell, 0)))?.pos ?? null
  } catch {
    return null
  }
}

function wrapperOf(editor: Editor, cell: number): HTMLElement | null {
  const element = editor.view.nodeDOM(cell)
  if (!(element instanceof HTMLElement)) return null
  return element.closest<HTMLElement>('.tableWrapper') ?? element.closest('table')
}
