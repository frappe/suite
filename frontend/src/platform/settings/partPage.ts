import { useDismissOnBack } from 'frappe-ui'
import { ref } from 'vue'

import { slideChange } from '@/platform/page-slide'

export function useSettingsPartPage() {
  const shown = ref(false)
  const entered = ref(false)

  function open() {
    if (entered.value) return
    entered.value = true
    void slideChange('forward', () => {
      shown.value = true
    })
  }

  function close() {
    if (!entered.value) return
    entered.value = false
    void slideChange('back', () => {
      shown.value = false
    })
  }

  useDismissOnBack(entered, close)

  return { shown, open, close }
}
