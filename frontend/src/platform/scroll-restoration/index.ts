import { shellScrollContainer } from 'frappe-ui'
import { nextTick, onScopeDispose, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { RouteLocationNormalized, Router } from 'vue-router'

const RESTORE_TIMEOUT_MS = 2000
const SCROLL_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

const pageScrollers: HTMLElement[] = []

function scroller(route: RouteLocationNormalized): HTMLElement | null {
  return route.meta.scroll === 'content'
    ? (pageScrollers.at(-1) ?? null)
    : shellScrollContainer.value
}

export function useRestoredScroll(element: MaybeRefOrGetter<HTMLElement | null | undefined>): void {
  let registered: HTMLElement | null = null
  const release = () => {
    if (!registered) return
    const index = pageScrollers.lastIndexOf(registered)
    if (index !== -1) pageScrollers.splice(index, 1)
    registered = null
  }
  watch(
    () => toValue(element) ?? null,
    (el) => {
      release()
      if (el) pageScrollers.push((registered = el))
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(release)
}

export function installScrollRestoration(router: Router): () => void {
  const positions = new Map<number, number>()
  let entry = entryKey(router)
  let popped = false
  let pending: { target: number; cancel: () => void } | null = null

  const stopListening = router.options.history.listen(() => {
    popped = true
  })

  const removeBeforeResolve = router.beforeResolve((_to, from) => {
    const el = scroller(from)
    if (entry !== undefined && el) positions.set(entry, pending?.target ?? el.scrollTop)
  })

  const removeAfterEach = router.afterEach((to, from, failure) => {
    const isPop = popped
    popped = false
    if (failure) return
    entry = entryKey(router)
    if (isPop) scrollTo(entry === undefined ? 0 : (positions.get(entry) ?? 0))
    else if (to.path !== from.path) scrollTo(0)
  })

  function scrollTo(target: number) {
    pending?.cancel()
    pending = target > 0 ? restore(router, target, () => (pending = null)) : null
    if (target === 0)
      void nextTick(() => {
        const el = scroller(router.currentRoute.value)
        if (el) el.scrollTop = 0
      })
  }

  return () => {
    pending?.cancel()
    stopListening()
    removeBeforeResolve()
    removeAfterEach()
  }
}
interface RestoreResult {
  target: number
  cancel: () => void
}

function restore(router: Router, target: number, done: () => void): RestoreResult {
  const deadline = performance.now() + RESTORE_TIMEOUT_MS
  let frame = 0
  let stopped = false

  const stop = () => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    for (const type of SCROLL_INPUT) window.removeEventListener(type, stop, true)
    done()
  }
  const attempt = () => {
    if (stopped) return
    const el = scroller(router.currentRoute.value)
    if (el && el.scrollHeight - el.clientHeight >= target) {
      el.scrollTop = target
      return stop()
    }
    if (performance.now() >= deadline) return stop()
    frame = requestAnimationFrame(attempt)
  }

  for (const type of SCROLL_INPUT)
    window.addEventListener(type, stop, { capture: true, passive: true })
  void nextTick(attempt)
  return { target, cancel: stop }
}

function entryKey(router: Router): number | undefined {
  const position = router.options.history.state.position
  return typeof position === 'number' ? position : undefined
}
