import { onScopeDispose, readonly, ref, type Ref } from 'vue'

export function useInteractionWithin(
  isInside: (target: Element) => boolean,
): Readonly<Ref<boolean>> {
  const inside = ref(false)
  function note(event: Event) {
    inside.value = event.target instanceof Element && isInside(event.target)
  }

  document.addEventListener('pointerdown', note, true)
  document.addEventListener('focusin', note, true)
  onScopeDispose(() => {
    document.removeEventListener('pointerdown', note, true)
    document.removeEventListener('focusin', note, true)
  })
  return readonly(inside)
}
