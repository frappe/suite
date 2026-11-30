import { onBeforeUnmount, onMounted, ref } from 'vue'

import { slideChange } from '@/platform/page-slide'

let partEntries = 0
export const settingsPartEntries = () => partEntries

export function useSettingsPartPage() {
  const shown = ref(false)
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  let pushed = false

  function open() {
    if (shown.value) return
    void slideChange('forward', () => {
      shown.value = true
    })
    history.pushState(
      {
        ...(history.state && typeof history.state === 'object' ? history.state : null),
        suiteSettingsPart: id,
      },
      '',
    )
    pushed = true
    partEntries += 1
  }

  function close() {
    if (pushed) history.back()
    else shown.value = false
  }

  function onPopState(event: PopStateEvent) {
    if (!pushed) return
    const state: unknown = event.state
    if (state && typeof state === 'object' && 'suiteSettingsPart' in state) {
      if (state.suiteSettingsPart === id) return
    }
    pushed = false
    partEntries -= 1
    void slideChange('back', () => {
      shown.value = false
    })
  }

  onMounted(() => window.addEventListener('popstate', onPopState))
  onBeforeUnmount(() => {
    window.removeEventListener('popstate', onPopState)
    if (pushed) partEntries -= 1
  })

  return { shown, open, close }
}
