import { onScopeDispose, watch, type Ref } from 'vue'

export function useHistoryEntry(open: Ref<boolean>): void {
  let entry: { id: string; href: string } | undefined

  const isEntry = (state: unknown, id: string) =>
    !!state && typeof state === 'object' && 'suiteOverlay' in state && state.suiteOverlay === id

  const leave = () => {
    const left = entry
    entry = undefined
    if (left && isEntry(history.state, left.id) && location.href === left.href) history.back()
  }

  const onPopState = (event: PopStateEvent) => {
    if (!entry || isEntry(event.state, entry.id)) return
    entry = undefined
    open.value = false
  }

  watch(
    open,
    (isOpen) => {
      if (!isOpen) return leave()
      if (entry) return
      entry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
        href: location.href,
      }
      history.pushState(
        {
          ...(history.state && typeof history.state === 'object' ? history.state : null),
          suiteOverlay: entry.id,
        },
        '',
      )
    },
    { immediate: true },
  )

  window.addEventListener('popstate', onPopState)
  onScopeDispose(() => {
    window.removeEventListener('popstate', onPopState)
    leave()
  })
}
