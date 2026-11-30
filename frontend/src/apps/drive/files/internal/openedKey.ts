import { ref, watch, type Ref } from 'vue'

export function useOpenedKey(element: Readonly<Ref<Element | null | undefined>>): Ref<number> {
  const key = ref(0)
  watch(element, async (current) => {
    const dialog = current?.closest('[role="dialog"]')
    if (!dialog || typeof dialog.getAnimations !== 'function') return
    await Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished))
    key.value += 1
  })
  return key
}
