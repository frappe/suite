import { ref } from 'vue'

const showShortcuts = ref(false)

export const useShortcuts = () => ({
  showShortcuts,
  openShortcuts: () => (showShortcuts.value = true),
})
