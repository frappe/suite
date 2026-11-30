import { computed, onBeforeUnmount, shallowRef, watch, type HTMLAttributes, type Ref } from 'vue'

export const SKELETON_BAR = '!bg-surface-gray-2 motion-reduce:animate-none'
const SKELETON_DELAY = 180

export interface SkeletonCell {
  class?: HTMLAttributes['class']
  hasDate?: boolean
}

export function useSkeletonDelay(isLoading: Ref<boolean>, delay = SKELETON_DELAY) {
  const isDue = shallowRef(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(isLoading, restart, { immediate: true })
  onBeforeUnmount(() => clearTimeout(timer))
  return computed(() => isLoading.value && !isDue.value)

  function restart(isLoadingNow: boolean) {
    clearTimeout(timer)
    isDue.value = false
    if (isLoadingNow) {
      timer = setTimeout(markDue, delay)
    }
  }

  function markDue() {
    isDue.value = true
  }
}
