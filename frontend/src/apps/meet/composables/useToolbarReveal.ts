import { computed, onScopeDispose, ref, watch } from 'vue'

export const IDLE_HIDE_MS = 10_000
export const FOCUSED_HIDE_MS = 3_000
export const EDGE_PX = 56

type Timer = ReturnType<typeof globalThis.setTimeout>

export interface ToolbarRevealOptions {
  autoHide: () => boolean
  focused: () => boolean
  held: () => boolean
  viewportHeight?: () => number
  setTimeout?: (run: () => void, ms: number) => Timer
  clearTimeout?: (timer: Timer) => void
}

export interface PointerSpot {
  clientY: number
}

export function useToolbarReveal(options: ToolbarRevealOptions) {
  const schedule =
    options.setTimeout ?? ((run: () => void, ms: number) => globalThis.setTimeout(run, ms))
  const unschedule = options.clearTimeout ?? ((timer: Timer) => globalThis.clearTimeout(timer))
  const viewportHeight = options.viewportHeight ?? (() => window.innerHeight)
  const isVisible = ref(true)
  const hides = computed(() => options.autoHide() || options.focused())
  let timer: Timer | null = null

  function cancel() {
    if (timer !== null) unschedule(timer)
    timer = null
  }

  function scheduleHide() {
    cancel()
    if (!hides.value || options.held()) return
    timer = schedule(
      () => {
        timer = null
        isVisible.value = false
      },
      options.focused() ? FOCUSED_HIDE_MS : IDLE_HIDE_MS,
    )
  }

  function show() {
    isVisible.value = true
    scheduleHide()
  }

  function atEdge(spot: PointerSpot) {
    return spot.clientY <= EDGE_PX || spot.clientY >= viewportHeight() - EDGE_PX
  }

  function onActivity(spot?: PointerSpot) {
    if (options.focused() && (!spot || !atEdge(spot))) return
    show()
  }

  function onEnter() {
    cancel()
    isVisible.value = true
  }

  function onLeave() {
    scheduleHide()
  }

  watch(hides, (hiding) => {
    if (hiding) scheduleHide()
    else {
      cancel()
      isVisible.value = true
    }
  })
  watch(options.focused, (focused) => {
    if (focused) scheduleHide()
  })
  watch(options.held, (held) => {
    if (held) {
      cancel()
      isVisible.value = true
    } else if (isVisible.value) scheduleHide()
  })
  onScopeDispose(cancel)

  return { isVisible, show, scheduleHide, onActivity, onEnter, onLeave }
}
