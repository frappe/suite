import { ref, watch } from 'vue'

const ALONE_REMINDER_DELAY = 2 * 60 * 1000

export function useAloneCallReminder(
  presence: () => 'inactive' | 'reconnecting' | 'shared' | 'alone',
) {
  const open = ref(false)
  let hasSharedCall = false
  let dismissed = false

  watch(
    presence,
    (state, _, onCleanup) => {
      if (state === 'inactive' || state === 'shared') {
        hasSharedCall = state === 'shared'
        dismissed = false
      }
      if (state !== 'alone' || !hasSharedCall || dismissed) return

      const timer = setTimeout(() => {
        open.value = true
      }, ALONE_REMINDER_DELAY)
      onCleanup(() => {
        clearTimeout(timer)
        open.value = false
      })
    },
    { immediate: true },
  )

  function stay() {
    dismissed = true
    open.value = false
  }

  return { open, stay }
}
