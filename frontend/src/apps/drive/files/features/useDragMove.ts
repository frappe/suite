import { useMediaQuery } from '@vueuse/core'
import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  reactive,
  ref,
  shallowReadonly,
  shallowRef,
  watch,
} from 'vue'

import { api, useQuery } from '@/api'
import { DRIVE_ROLES, type DriveNode, type DriveRoots } from '@/apps/drive/client/types'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { useWorkspace } from '@/platform/workspace'

import { LOCATION_LABELS, locationLabel, locationTitle } from '../internal/locations'
import { refusal } from './batches'
import {
  cancelDrag,
  draggedItems,
  hoverDrag,
  moveDrag,
  pressDrag,
  releaseDrag,
  type DraggedItems,
  type DragState,
  type DropTarget,
} from './dragMove'
import { previewMoveAccess, type MoveAccessChange, type MovePreview } from './folderPicker'
import type { Point } from './marquee'
import { scrollNearEdge, scrollParent, swallowNextClick } from './useMarquee'

export const TRASH_TARGET = 'trash'
const DRAG_HANDLE = 'data-drag-handle'
const DROP_TARGET = 'data-drop-target'
const DROP_CRUMBS = 'data-drop-crumbs'

export function useDragMove(options: {
  enabled: () => boolean
  rows: () => readonly DriveNode[]
  selection: () => readonly string[]
  folder: () => DriveNode | null | undefined
  roots: () => DriveRoots | null | undefined
  move: (
    dragged: DraggedItems,
    folder: { node: string; title: string },
    undoable: boolean,
  ) => Promise<unknown>
  trash: (dragged: DraggedItems) => Promise<unknown>
}) {
  const instance = getCurrentInstance()
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)')
  const state = shallowRef<DragState | null>(null)
  const pointer = ref<Point>({ x: 0, y: 0 })
  const review = reactive<{ open: boolean; change: MoveAccessChange | null; destination: string }>({
    open: false,
    change: null,
    destination: '',
  })
  const { workspaceName: workspace } = useWorkspace()
  let scroller: HTMLElement | null = null
  let frame = 0
  let hovered: string | null = null
  let answer: ((confirmed: boolean) => void) | null = null

  const trail = computed(() => {
    const folder = options.folder()
    if (!folder) return []
    const steps = [
      ...(folder.breadcrumbs ?? []),
      { name: folder.name, title: folder.title, role: folder.access?.role },
    ]
    return steps.map((step, index) => ({
      kind: 'folder' as const,
      node: step.name,
      title: locationTitle(step, options.roots()),
      role: step.role,
      ancestors: steps.slice(0, index).map((each) => each.name),
    }))
  })

  const dragging = computed(() => state.value?.phase === 'dragging')
  const organizationNode = computed(() => options.roots()?.organization?.node ?? null)
  const organization = useQuery(api.drive.nodes.get, () =>
    dragging.value &&
    organizationNode.value &&
    !trail.value.some((step) => step.node === organizationNode.value)
      ? { node: organizationNode.value, expand: 'access' }
      : false,
  )

  function targetFor(key: string): DropTarget | null {
    if (key === TRASH_TARGET) return { kind: 'trash' }
    const step = trail.value.find((each) => each.node === key)
    if (step) return step
    const ancestors = trail.value.map((each) => each.node)
    const row = options.rows().find((each) => each.name === key && each.kind === 'folder')
    if (row)
      return { kind: 'folder', node: key, title: row.title, role: row.access?.role, ancestors }
    const roots = options.roots()
    if (key === roots?.personal?.node) {
      const title = LOCATION_LABELS.personal
      return { kind: 'folder', node: key, title, role: DRIVE_ROLES.manage, ancestors: [] }
    }
    if (key === organizationNode.value) {
      const title = locationLabel('organization')
      const role = organization.data?.access?.role
      return { kind: 'folder', node: key, title, role, ancestors: [] }
    }
    return null
  }

  function isOn() {
    return finePointer.value && options.enabled()
  }

  function press(event: PointerEvent, row: DriveNode): boolean {
    if (!isOn() || event.pointerType !== 'mouse' || event.button !== 0) return false
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
    const handle = event.target instanceof Element && event.target.closest(`[${DRAG_HANDLE}]`)
    if (!(handle instanceof HTMLElement)) return false
    const start = { x: event.clientX, y: event.clientY }
    const pressed = pressDrag(start, draggedItems(row, options.selection(), options.rows()))
    if (!pressed) return false
    state.value = pressed
    pointer.value = start
    scroller = scrollParent(handle)
    window.addEventListener('pointermove', onPointermove)
    window.addEventListener('pointerup', onPointerup)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('keydown', onKeydown, { capture: true })
    window.addEventListener('dragstart', preventDefault, { capture: true })
    return true
  }

  function onPointermove(event: PointerEvent) {
    const current = state.value
    if (!current) return
    pointer.value = { x: event.clientX, y: event.clientY }
    if (current.phase !== 'pressed') return
    state.value = moveDrag(current, pointer.value)
    if (state.value.phase !== 'dragging') return
    window.getSelection()?.removeAllRanges()
    document.body.style.userSelect = 'none'
    frame = requestAnimationFrame(tick)
  }

  function tick() {
    const current = state.value
    if (current?.phase !== 'dragging') return
    if (scroller) scrollNearEdge(scroller, pointer.value.y)
    const key = targetKeyAt(pointer.value)
    const target = key ? targetFor(key) : null
    const role = target?.kind === 'folder' ? target.role : undefined
    const known = current.target?.kind === 'folder' ? current.target.role : undefined
    if (key !== hovered || role !== known) {
      hovered = key
      state.value = hoverDrag(current, target)
    }
    frame = requestAnimationFrame(tick)
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || state.value?.phase !== 'dragging') return
    event.preventDefault()
    event.stopImmediatePropagation()
    cancelAnimationFrame(frame)
    state.value = cancelDrag(state.value)
  }

  function onPointerup() {
    const ended = state.value
    stop()
    if (!ended) return
    const { drop, swallowClick } = releaseDrag(ended)
    if (swallowClick) swallowNextClick()
    if (!drop) return
    const done =
      drop.target.kind === 'trash'
        ? options.trash(drop.dragged)
        : dropInto(drop.dragged, drop.target)
    done.catch((error: unknown) => {
      const report = instance?.appContext.config.errorHandler
      if (report) report(error, instance?.proxy ?? null, 'drag to move')
      else console.error(error)
    })
  }

  async function dropInto(dragged: DraggedItems, target: DropTarget & { kind: 'folder' }) {
    let preview: MovePreview
    try {
      preview = await previewMoveAccess(dragged.items, target.node, workspace.value)
    } catch (cause) {
      toast.error(refusal(target.node, cause).message)
      return
    }
    const { change, undoable } = preview
    if (change && !(await confirmAccess(change, target.title))) return
    await options.move(dragged, { node: target.node, title: target.title }, undoable)
  }

  function confirmAccess(change: MoveAccessChange, destination: string): Promise<boolean> {
    answer?.(false)
    review.change = change
    review.destination = destination
    review.open = true
    return new Promise((resolve) => (answer = resolve))
  }
  function settleReview(confirmed: boolean) {
    answer?.(confirmed)
    answer = null
  }
  function closeReview() {
    review.open = false
  }
  watch(
    () => review.open,
    (open) => {
      if (!open) settleReview(false)
    },
  )

  function stop() {
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', onPointermove)
    window.removeEventListener('pointerup', onPointerup)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('blur', stop)
    window.removeEventListener('keydown', onKeydown, { capture: true })
    window.removeEventListener('dragstart', preventDefault, { capture: true })
    if (state.value && state.value.phase !== 'pressed') document.body.style.userSelect = ''
    state.value = null
    hovered = null
    scroller = null
  }
  onBeforeUnmount(() => {
    stop()
    settleReview(false)
  })

  const image = computed(() => {
    const current = state.value
    return current?.phase === 'dragging'
      ? { items: current.dragged.items, check: current.check }
      : null
  })

  return {
    isOn,
    press,
    isDragged(id: string) {
      const current = state.value
      return current?.phase === 'dragging' && current.dragged.items.some((item) => item.name === id)
    },
    accepts(key: string) {
      const current = state.value
      if (current?.phase !== 'dragging' || current.check?.status !== 'allowed') return false
      const target = current.target
      return (target?.kind === 'trash' ? TRASH_TARGET : target?.node) === key
    },
    image,
    pointer,
    review: shallowReadonly(review),
    settleReview,
    closeReview,
  }
}

export type DragMove = ReturnType<typeof useDragMove>

function targetKeyAt(point: Point): string | null {
  const element = document.elementFromPoint(point.x, point.y)
  const marked =
    element?.closest(`[${DROP_TARGET}]`) ??
    element?.closest(`[${DROP_CRUMBS}] a`)?.querySelector(`[${DROP_TARGET}]`)
  return marked?.getAttribute(DROP_TARGET) ?? null
}

function preventDefault(event: Event) {
  event.preventDefault()
}
