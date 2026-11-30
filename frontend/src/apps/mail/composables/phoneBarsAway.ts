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
} from 'vue'

import { useMobileSelection } from '@/apps/mail/utils/composables'

const SLACK = 8

const away = ref(false)

export const usePhoneBarsAway = () => readonly(away)

export const hidePhoneBarsOnScroll = (list: Ref<HTMLElement | null | undefined>) => {
  let last = 0
  useEventListener(
    list,
    'scroll',
    () => {
      const el = list.value
      if (!el) return
      const top = Math.min(Math.max(el.scrollTop, 0), el.scrollHeight - el.clientHeight)
      if (top <= 0) away.value = false
      else if (Math.abs(top - last) < SLACK) return
      else away.value = top > last
      last = top
    },
    { passive: true },
  )
  const { isMobileSelectionActive } = useMobileSelection()
  watch(isMobileSelectionActive, () => (away.value = false))
  watch(list, () => {
    away.value = false
    last = 0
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
      root.classList.toggle('mail-phone-bar', lift.value > 0)
      root.style.setProperty('--mail-phone-bar', `${lift.value}px`)
    }),
  )

export const liftToastsOver = (bar: Ref<HTMLElement | null>) => {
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
