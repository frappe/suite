import {
  computed,
  nextTick,
  onBeforeUnmount,
  reactive,
  readonly,
  shallowRef,
  type Component,
  type Ref,
} from 'vue'

import { COMMIT_SHARE, createSwipeGesture } from '@/apps/mail/utils/swipeGesture'

export type SwipeSide = 'left' | 'right'

export interface RowSwipeAction {
  icon: Component
  label: string
  tone: 'red' | 'gray'
  asks?: boolean
}

export const ROW_SWIPE_MS = 200
const KEPT_AFTER_MS = 1500

let moving: symbol | null = null

export function useRowSwipe({
  el,
  enabled,
  action,
  commit,
}: {
  el: Ref<HTMLElement | null>
  enabled: () => boolean
  action: (side: SwipeSide) => RowSwipeAction | undefined
  commit: (side: SwipeSide) => void
}) {
  const me = Symbol('row')
  const gesture = createSwipeGesture()
  const state = reactive<{
    dx: number
    settling: boolean
    height: number | null
  }>({ dx: 0, settling: false, height: null })
  const lastSide = shallowRef<SwipeSide | null>(null)
  const held = shallowRef<RowSwipeAction>()
  let width = 0
  let dragging = false
  let dragged = false
  let alive = true
  let timer: ReturnType<typeof setTimeout> | undefined

  const side = computed<SwipeSide | null>(() => {
    if (state.dx) return state.dx < 0 ? 'left' : 'right'
    return state.settling ? lastSide.value : null
  })
  const shown = computed(() => held.value ?? (side.value ? action(side.value) : undefined))
  const armed = computed(() => !!width && Math.abs(state.dx) >= width * COMMIT_SHARE)
  const boxStyle = computed(() =>
    state.height === null
      ? undefined
      : {
          height: `${String(state.height)}px`,
          overflow: 'hidden',
          transition: `height ${String(ROW_SWIPE_MS)}ms ease-out`,
        },
  )

  const after = (ms: number, then: () => void) => {
    clearTimeout(timer)
    timer = setTimeout(then, ms)
  }

  function rest() {
    clearTimeout(timer)
    Object.assign(state, { dx: 0, settling: false, height: null })
    lastSide.value = null
    held.value = undefined
    if (moving === me) moving = null
  }

  function settle(dx: number, then: () => void) {
    Object.assign(state, { dx, settling: true })
    after(ROW_SWIPE_MS, then)
  }

  function go(to: SwipeSide) {
    settle(to === 'left' ? -width : width, async () => {
      const box = el.value
      const height = box?.offsetHeight ?? 0
      state.height = height
      await nextTick()
      if (!alive) return
      void box?.offsetHeight
      state.height = 0
      after(ROW_SWIPE_MS, () => {
        commit(to)
        if (moving === me) moving = null
        after(KEPT_AFTER_MS, () => {
          state.height = height
          after(ROW_SWIPE_MS, () => {
            state.height = null
            settle(0, rest)
          })
        })
      })
    })
  }

  function onTouchStart(e: TouchEvent) {
    dragged = false
    const touch = e.touches[0]
    const busy = state.settling || state.height !== null
    if (!enabled() || moving || busy || !el.value || !touch) return gesture.cancel()
    width = el.value.offsetWidth
    gesture.start(touch.clientX, touch.clientY, performance.now(), e.touches.length)
  }

  function onTouchMove(e: TouchEvent) {
    const touch = e.touches[0]
    if (!touch) return
    const move = gesture.move(touch.clientX, touch.clientY, performance.now())
    if (move.phase !== 'drag') return
    if (moving && moving !== me) return gesture.cancel()
    moving = me
    dragging = true
    if (e.cancelable) e.preventDefault()
    const way = move.dx < 0 ? 'left' : 'right'
    state.dx = action(way) ? move.dx : 0
    if (state.dx) lastSide.value = way
  }

  function onTouchEnd(e: TouchEvent) {
    const x = e.changedTouches[0]?.clientX ?? 0
    const offset = gesture.end(x, performance.now(), width)
    if (!dragging) return
    dragging = false
    dragged = true

    const to: SwipeSide | null = offset === 1 ? 'left' : offset === -1 ? 'right' : null
    const does = to ? action(to) : undefined
    if (!to || !does) return settle(0, rest)
    held.value = does
    lastSide.value = to
    if (does.asks) {
      settle(0, rest)
      return commit(to)
    }
    go(to)
  }

  function onTouchCancel() {
    gesture.cancel()
    if (!dragging) return
    dragging = false
    settle(0, rest)
  }

  onBeforeUnmount(() => {
    alive = false
    clearTimeout(timer)
    if (moving === me) moving = null
  })

  return {
    swipe: readonly(state),
    side,
    shown,
    armed,
    boxStyle,
    wasDragged: () => dragged,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  }
}
