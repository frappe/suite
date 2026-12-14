import { nextTick } from 'vue'
import type { RouteLocationRaw, Router } from 'vue-router'

/** `sheet-` moves only the screen inside a sheet (`.sheet-screen`); the page around it stays. */
export type PageSlide = 'forward' | 'back' | 'up' | 'down' | 'sheet-forward' | 'sheet-back'

let swipedBackAt = 0
if (typeof window !== 'undefined')
  window.addEventListener('popstate', (event) => {
    if ('hasUAVisualTransition' in event && event.hasUAVisualTransition)
      swipedBackAt = performance.now()
  })

const canSlide = () =>
  typeof document !== 'undefined' &&
  'startViewTransition' in document &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
  performance.now() - swipedBackAt > 500

export const slideChange = (
  direction: PageSlide,
  change: () => void | Promise<void>,
): Promise<void> => {
  if (!canSlide()) return Promise.resolve(change())
  const root = document.documentElement
  root.dataset.pageSlide = direction
  let pictured = false
  const transition = document.startViewTransition(async () => {
    pictured = true
    await change()
    await nextTick()
  })
  void transition.finished.finally(() => delete root.dataset.pageSlide)
  setTimeout(() => !pictured && transition.skipTransition(), 200)
  return transition.updateCallbackDone
}

/**
 * Hands what a page opens with to it as it slides up, for a page whose content lives in memory
 * rather than its address. The page takes it once; a reload finds nothing.
 * @returns `open` to slide the page in with a value, and `take` for the page to read it
 */
export const pageHandoff = <T>() => {
  let pending: T | undefined
  return {
    take: (): T | undefined => {
      const taken = pending
      pending = undefined
      return taken
    },
    open: (router: Router, to: RouteLocationRaw, value: T) => {
      pending = value
      let failure: Awaited<ReturnType<Router['push']>>
      return slideChange('up', async () => {
        failure = await router.push(to)
      }).then(() => failure)
    },
  }
}

export const slideRouteChange = (router: Router, direction: PageSlide): Promise<void> =>
  new Promise((proceed) => {
    void slideChange(direction, async () => {
      const landed = new Promise<void>((done) => {
        const stop = router.afterEach(() => {
          stop()
          done()
        })
      })
      proceed()
      await landed
    })
  })
