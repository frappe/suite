import { computed, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'

const requests = ref(0)

export const railHidden = computed(() => requests.value > 0)

export function useHideRail(when: MaybeRefOrGetter<boolean> = true): void {
  let isRequested = false
  function request(isWanted: boolean) {
    if (isWanted === isRequested) return

    isRequested = isWanted
    if (isWanted) {
      requests.value += 1
    } else {
      requests.value -= 1
    }
  }

  watch(() => toValue(when), request, { immediate: true })
  onScopeDispose(() => request(false))
}
