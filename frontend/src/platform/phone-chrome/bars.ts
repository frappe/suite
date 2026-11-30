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

const SLACK = 8

const away = ref(false)

export const usePhoneBarsAway = () => readonly(away)

export const hidePhoneBarsOnScroll = (
  list: Ref<HTMLElement | null | undefined>,
  { showOn, within = false }: { showOn?: WatchSource; within?: boolean } = {},
) => {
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
      if (within && (el.scrollHeight <= el.clientHeight || el.closest('[inert]'))) return
      const top = Math.min(Math.max(el.scrollTop, 0), el.scrollHeight - el.clientHeight)
      const last = lastOf.get(el) ?? (within ? undefined : 0)
      if (!touched || last === undefined) lastOf.set(el, top)
      else if (top <= 0) away.value = false
      else if (Math.abs(top - last) < SLACK) return
      else away.value = top > last
      lastOf.set(el, top)
    },
    { passive: true, capture: within },
  )
  if (showOn)
    watch(showOn, () => {
      away.value = false
      touched = !within
    })
  watch(list, () => {
    away.value = false
    lastOf = new WeakMap()
    touched = !within
  })
  onScopeDispose(() => (away.value = false))
}

const barHeights = reactive(new Map<symbol, number>())
const lift = computed(() => (away.value ? 0 : Math.max(0, ...barHeights.values())))
let lifting = false

const startLifting = () =>
  effectScope(true).run(() =>
    watchEffect(() => {
      const root = document.documentElement
      root.classList.toggle('phone-bar', lift.value > 0)
      root.style.setProperty('--phone-bar', `${lift.value}px`)
    }),
  )

export const liftToastsOver = (bar: Readonly<Ref<HTMLElement | null>>) => {
  const key = Symbol()
  const measure = (el: HTMLElement) => {
    const island = el.lastElementChild
    barHeights.set(key, el.offsetHeight - (island instanceof HTMLElement ? island.offsetTop : 0))
  }
  useResizeObserver(bar, () => bar.value && measure(bar.value), { box: 'border-box' })
  watch(bar, (el) => (el ? measure(el) : barHeights.delete(key)))
  onScopeDispose(() => barHeights.delete(key))
  if (lifting) return
  lifting = true
  startLifting()
}
