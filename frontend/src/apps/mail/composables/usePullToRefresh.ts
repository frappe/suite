import { useEventListener } from '@vueuse/core'
import { computed, ref, watch, type StyleValue } from 'vue'

import { useSyncNow } from '@/apps/mail/composables/useChangeSync'
import { createPullGesture, REFRESH_AT } from '@/apps/mail/utils/pullGesture'

const MIN_SPIN = 500
const MAX_SPIN = 15_000
const MAX_SYNC_WAIT = 5_000
const HOLD_AT = 52
export const SETTLE_MS = 250

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

interface Options {
  scroller: () => HTMLElement | null | undefined
  enabled: () => boolean
  refresh: () => Promise<unknown>
  screen: () => unknown
}

export function usePullToRefresh({ scroller, enabled, refresh, screen }: Options) {
  const syncNow = useSyncNow()
  const gesture = createPullGesture()
  const offset = ref(0)
  const pulling = ref(false)
  const refreshing = ref(false)
  const easing = ref(false)
  let easingTimer: ReturnType<typeof setTimeout> | undefined
  let pulls = 0
  const target = computed(() => (enabled() ? scroller() : null))

  const settle = () => {
    pulling.value = false
    if (!offset.value) return
    offset.value = 0
    easing.value = true
    clearTimeout(easingTimer)
    easingTimer = setTimeout(() => (easing.value = false), SETTLE_MS)
  }

  watch(target, () => {
    if (refreshing.value) return
    gesture.cancel()
    settle()
  })

  watch(screen, () => {
    pulls += 1
    refreshing.value = false
    gesture.cancel()
    settle()
  })

  useEventListener(
    target,
    'touchstart',
    (event: TouchEvent) => {
      const touch = event.touches[0]
      if (refreshing.value || !touch) return
      gesture.start(
        touch.clientX,
        touch.clientY,
        target.value?.scrollTop ?? 0,
        event.touches.length,
      )
      if (event.touches.length > 1) settle()
    },
    { passive: true },
  )
  useEventListener(
    target,
    'touchmove',
    (event: TouchEvent) => {
      const touch = event.touches[0]
      if (refreshing.value || !touch) return
      const move = gesture.move(touch.clientX, touch.clientY)
      if (move.offset > 0 && event.cancelable) event.preventDefault()
      pulling.value = move.offset > 0
      offset.value = move.offset
    },
    { passive: false },
  )
  useEventListener(
    target,
    'touchend',
    () => {
      if (refreshing.value) return
      if (!gesture.end()) return settle()
      pulling.value = false
      refreshing.value = true
      offset.value = HOLD_AT
      const pull = ++pulls
      const synced = Promise.race([syncNow(), wait(MAX_SYNC_WAIT)])
      const read = Promise.all([synced.then(refresh), wait(MIN_SPIN)]).catch(() => {})
      void Promise.race([read, wait(MAX_SPIN)]).finally(() => {
        if (pull !== pulls) return
        refreshing.value = false
        settle()
      })
    },
    { passive: true },
  )
  useEventListener(
    target,
    'touchcancel',
    () => {
      if (refreshing.value) return
      gesture.cancel()
      settle()
    },
    { passive: true },
  )

  const listStyle = computed<StyleValue>(() =>
    offset.value || easing.value
      ? {
          transform: `translateY(${offset.value}px)`,
          transition: pulling.value ? 'none' : `transform ${SETTLE_MS}ms var(--page-slide-ease)`,
        }
      : undefined,
  )

  return {
    offset,
    pulling,
    refreshing,
    progress: computed(() => Math.min(offset.value / REFRESH_AT, 1)),
    listStyle,
  }
}
