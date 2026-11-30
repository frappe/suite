// A phone app's floating bars (its bottom bar with its round button, such as Mail's Compose or
// Calendar's New event, and Mail's selection bar) step aside while a list scrolls down, giving it the
// whole screen, and come back on the first scroll up, at the top of the list, and whenever what the
// page passes as `showOn` changes (Mail's selecting starting or stopping).
import { useEventListener, useResizeObserver } from '@vueuse/core'
import {
  computed,
  effectScope,
  onScopeDispose,
  reactive,
  readonly,
  ref,
  watch,
  watchEffect,
  type Ref,
  type WatchSource,
} from 'vue'

// How far a list scrolls one way before the bars follow, so a finger resting on the glass, or a
// short nudge, leaves them be.
const SLACK = 8

const away = ref(false)

export const usePhoneBarsAway = () => readonly(away)

/**
 * Call in the setup of a page whose list runs under the bars. A change of `showOn` brings them back.
 * With `within`, `list` is a box around the list rather than the list itself, for a view that keeps
 * its own scroller (Calendar's, drawn by the library): whatever scrolls up and down inside it counts,
 * once the person has touched it. Such a view scrolls itself as it opens (to today, to the hour now),
 * and that is no reason for the bars to go.
 */
export const hidePhoneBarsOnScroll = (
  list: Ref<HTMLElement | null | undefined>,
  { showOn, within = false }: { showOn?: WatchSource; within?: boolean } = {},
) => {
  // Where each scroller was last, so a box's scrollers are each measured against themselves. The
  // list starts at its top; a scroller in a box first heard of says only where it is.
  let lastOf = new WeakMap<Element, number>()
  let touched = !within
  const touch = () => (touched = true)
  if (within) {
    useEventListener(list, 'touchstart', touch, { passive: true })
    useEventListener(list, 'wheel', touch, { passive: true })
  }
  useEventListener(
    list,
    'scroll',
    (event: Event) => {
      const el = within ? event.target : list.value
      if (!(el instanceof HTMLElement)) return
      // A row that scrolls sideways inside the box is no scroll of the list, and one drawn off
      // screen (`inert`, such as a calendar's next period) is no scroll the person made.
      if (within && (el.scrollHeight <= el.clientHeight || el.closest('[inert]'))) return
      // Clamped: the rubber band past either end is no scroll the other way.
      const top = Math.min(Math.max(el.scrollTop, 0), el.scrollHeight - el.clientHeight)
      const last = lastOf.get(el) ?? (within ? undefined : 0)
      // Where the view put itself is where the person's scrolling starts from.
      if (!touched || last === undefined) lastOf.set(el, top)
      else if (top <= 0) away.value = false
      else if (Math.abs(top - last) < SLACK) return
      else away.value = top > last
      lastOf.set(el, top)
    },
    // Scrolls do not bubble: a box hears its scrollers' only while capturing.
    { passive: true, capture: within },
  )
  // A box's next view scrolls itself again as it opens.
  if (showOn)
    watch(showOn, () => {
      away.value = false
      touched = !within
    })
  // The next list, or a page without one (Profile), starts with the bars in place.
  watch(list, () => {
    away.value = false
    lastOf = new WeakMap()
    touched = !within
  })
  onScopeDispose(() => (away.value = false))
}

// Toasts rise above whichever bar is in place, and come back down while it is away. Each bar
// reports how far its island (its last child) stands off the bottom, the safe area included; the
// round button over the island (Compose, Select All) may be covered. The tallest in place wins.
const barHeights = reactive(new Map<symbol, number>())
const lift = computed(() => (away.value ? 0 : Math.max(0, ...barHeights.values())))
let lifting = false

// Outlives the bar that started it, so a bar coming and going leaves it running.
const startLifting = () =>
  effectScope(true).run(() =>
    // Read by the toaster rule in index.css.
    watchEffect(() => {
      const root = document.documentElement
      root.classList.toggle('phone-bar', lift.value > 0)
      root.style.setProperty('--phone-bar', `${lift.value}px`)
    }),
  )

/** Call in the setup of a phone bar; `bar` is its outermost element, null while it is not shown. */
export const liftToastsOver = (bar: Readonly<Ref<HTMLElement | null>>) => {
  const key = Symbol()
  const measure = (el: HTMLElement) => {
    const island = el.lastElementChild
    barHeights.set(key, el.offsetHeight - (island instanceof HTMLElement ? island.offsetTop : 0))
  }
  // Its border box: the safe area below the island is padding, which the content box leaves out, and
  // it changes under a bar already in place (Android's, as the keyboard goes).
  useResizeObserver(bar, () => bar.value && measure(bar.value), { box: 'border-box' })
  // Measured on showing too, so the first toast need not wait for the observer.
  watch(bar, (el) => (el ? measure(el) : barHeights.delete(key)))
  onScopeDispose(() => barHeights.delete(key))
  if (lifting) return
  lifting = true
  startLifting()
}
