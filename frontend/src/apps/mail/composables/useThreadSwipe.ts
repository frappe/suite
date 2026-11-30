import { computed, onMounted, onUnmounted, reactive, readonly, shallowReactive, watch } from 'vue'

import { createSwipeGesture, type SwipeOffset } from '@/apps/mail/utils/swipeGesture'

export interface ThreadSwipe {
  dx: number
  settling: boolean
}

export interface ThreadSlot {
  id?: string
  key: string
  beside?: SwipeOffset
}

export const SETTLE_MS = 250
const RESIST = 1 / 3

export interface SwipePoint {
  phase: 'start' | 'move' | 'end' | 'cancel'
  x: number
  y: number
  count?: number
}

function inSidewaysScroller(from: Element) {
  for (let el: Element | null = from; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1) continue
    const { overflowX } = getComputedStyle(el)
    if (overflowX === 'auto' || overflowX === 'scroll') return true
  }
  return false
}

export function useThreadSwipe<Pane, Row>({
  enabled,
  open,
  byOffset,
  rowOf,
  step,
}: {
  enabled: () => boolean
  open: () => string | undefined
  byOffset: (offset: SwipeOffset) => string | undefined
  rowOf: (id: string | undefined) => Row | undefined
  step: (offset: SwipeOffset) => unknown
}) {
  const gesture = createSwipeGesture()
  const swipe = reactive<ThreadSwipe>({ dx: 0, settling: false })
  let settle: ReturnType<typeof setTimeout> | undefined

  function rest() {
    clearTimeout(settle)
    Object.assign(swipe, { dx: 0, settling: false })
  }
  watch(open, rest)

  const slots = computed<ThreadSlot[]>(() => {
    const id = open()
    if (!enabled() || !id) return [{ id, key: 'open' }]
    const prev = byOffset(-1)
    const next = byOffset(1)
    return [
      ...(prev ? [{ id: prev, key: prev, beside: -1 as const }] : []),
      { id, key: id },
      ...(next ? [{ id: next, key: next, beside: 1 as const }] : []),
    ]
  })

  const panes = shallowReactive(new Map<string, Pane>())
  const holdPane = (slot: ThreadSlot) => (pane: unknown) => {
    if (!pane) {
      panes.delete(slot.key)
      return
    }
    // SAFETY: bound only as the ref of the view's thread pane in that slot.
    panes.set(slot.key, pane as Pane)
  }
  const slotRows = computed(() => slots.value.map((slot) => ({ ...slot, row: rowOf(slot.id) })))
  const openPane = computed(() => {
    const slot = slots.value.find((each) => !each.beside)
    return (slot && panes.get(slot.key)) ?? null
  })

  function start(x: number, y: number, count: number) {
    if (!enabled() || swipe.settling) return gesture.cancel()
    gesture.start(x, y, performance.now(), count)
  }

  function move(x: number, y: number) {
    const { phase, dx } = gesture.move(x, y, performance.now())
    if (phase !== 'drag') return false
    swipe.dx = byOffset(dx < 0 ? 1 : -1) ? dx : dx * RESIST
    return true
  }

  function end(x: number) {
    if (swipe.settling) return
    const offset = gesture.end(x, performance.now(), window.innerWidth)
    const goes = offset !== null && !!byOffset(offset)
    if (!goes && !swipe.dx) return rest()

    swipe.settling = true
    swipe.dx = goes ? -offset * window.innerWidth : 0
    clearTimeout(settle)
    settle = setTimeout(async () => {
      if (goes) await step(offset)
      rest()
    }, SETTLE_MS)
  }

  function cancel() {
    gesture.cancel()
    end(0)
  }

  function onPoint({ phase, x, y, count = 1 }: SwipePoint) {
    if (phase === 'start') start(x, y, count)
    else if (phase === 'move') move(x, y)
    else if (phase === 'end') end(x)
    else cancel()
  }

  const onTouchStart = (e: TouchEvent) => {
    if (e.target instanceof Element && inSidewaysScroller(e.target)) return gesture.cancel()
    start(e.touches[0]!.screenX, e.touches[0]!.screenY, e.touches.length)
  }
  const onTouchMove = (e: TouchEvent) => {
    const touch = e.touches[0]
    if (touch && move(touch.screenX, touch.screenY) && e.cancelable) e.preventDefault()
  }
  const onTouchEnd = (e: TouchEvent) => end(e.changedTouches[0]!.screenX)
  const onTouchCancel = () => cancel()

  const onFramePoint = (e: Event) => {
    if (!(e instanceof CustomEvent)) return
    // SAFETY: EmailContent sends this event only with the point its own frame posted, checked there.
    const point = e.detail as SwipePoint
    onPoint(point)
  }
  onMounted(() => window.addEventListener('email-swipe-point', onFramePoint))
  onUnmounted(() => {
    window.removeEventListener('email-swipe-point', onFramePoint)
    clearTimeout(settle)
  })

  return {
    swipe: readonly(swipe),
    slots: slotRows,
    holdPane,
    openPane,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  }
}
