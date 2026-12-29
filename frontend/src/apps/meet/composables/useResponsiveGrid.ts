import { useMediaQuery } from '@vueuse/core'
import { computed, type ComputedRef } from 'vue'

interface UseResponsiveGridReturn {
  isMobile: ComputedRef<boolean>
  maxPinnedPeople: ComputedRef<number>
}

export function useResponsiveGrid(): UseResponsiveGridReturn {
  const isMedium = useMediaQuery('(min-width: 768px)')
  const isMobile = computed(() => !isMedium.value)
  const maxPinnedPeople = computed<number>(() => (isMobile.value ? 2 : 4))

  return { isMobile, maxPinnedPeople }
}
