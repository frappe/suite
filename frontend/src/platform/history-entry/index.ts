import { onScopeDispose, watch, type Ref } from 'vue'
import type { Router } from 'vue-router'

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

const overlayEntries = (): number => {
  const state: unknown = history.state
  if (!state || typeof state !== 'object' || !('frappeUIOverlays' in state)) return 0
  return Array.isArray(state.frappeUIOverlays) ? state.frappeUIOverlays.length : 0
}

/**
 * Goes back to the page before this one, past the history entries of sheets and dialogs. A sheet
 * closed by the same tap is still removing its own entry, so this waits for that first.
 * @param router the app's router
 */
export async function leavePage(router: Router): Promise<void> {
  if (overlayEntries())
    await new Promise<void>((done) => {
      const settled = () => {
        window.removeEventListener('popstate', settled)
        clearTimeout(timer)
        setTimeout(done, 0)
      }
      const timer = setTimeout(settled, 300)
      window.addEventListener('popstate', settled)
    })
  router.go(-1 - overlayEntries())
}
