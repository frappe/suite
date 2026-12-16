import { computed, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'

const requests = ref(0)

export const shellPhoneChromeRequested = computed(() => requests.value > 0)

export function useShellPhoneChrome(when: MaybeRefOrGetter<boolean> = true): void {
  let requested = false
  const request = (on: boolean) => {
    if (on === requested) return
    requested = on
    requests.value += on ? 1 : -1
  }
  watch(() => toValue(when), request, { immediate: true })
  onScopeDispose(() => request(false))
}

const navHides = ref(0)

export const shellPhoneNavHidden = computed(() => navHides.value > 0)

export function useHideShellPhoneNav(when: MaybeRefOrGetter<boolean> = true): void {
  let hiding = false
  const request = (on: boolean) => {
    if (on === hiding) return
    hiding = on
    navHides.value += on ? 1 : -1
  }
  watch(() => toValue(when), request, { immediate: true })
  onScopeDispose(() => request(false))
}

export { hidePhoneBarsOnScroll, liftToastsOver, usePhoneBarsAway } from './bars'
