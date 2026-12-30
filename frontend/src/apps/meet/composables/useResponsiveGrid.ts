import { useMediaQuery } from '@vueuse/core'
import { computed } from 'vue'

export function useResponsiveGrid() {
  const isMedium = useMediaQuery('(min-width: 768px)')
  const isMobile = computed(() => !isMedium.value)
  const maxPinnedPeople = computed(() => (isMobile.value ? 2 : 4))

  return { isMobile, maxPinnedPeople }
}
