export function whenIdle(work: () => void, timeout = 2000): void {
  if (typeof window === 'undefined') return
  if ('requestIdleCallback' in window) window.requestIdleCallback(work, { timeout })
  else setTimeout(work, Math.min(timeout, 300))
}
