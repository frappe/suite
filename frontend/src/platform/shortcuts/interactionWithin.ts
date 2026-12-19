import { customRef, onScopeDispose, type Ref } from 'vue'

export function useInteractionWithin(
  isInside: (target: Element) => boolean,
): Readonly<Ref<boolean>> {
  let last: Element | null = null
  let notify = () => {}
  const inside = customRef<boolean>((track, trigger) => {
    notify = trigger
    return {
      get() {
        track()
        return !!last?.isConnected
      },
      set() {},
    }
  })
  function note(event: Event) {
    last = event.target instanceof Element && isInside(event.target) ? event.target : null
    notify()
  }

  document.addEventListener('pointerdown', note, true)
  document.addEventListener('focusin', note, true)
  onScopeDispose(() => {
    document.removeEventListener('pointerdown', note, true)
    document.removeEventListener('focusin', note, true)
  })
  return inside
}
