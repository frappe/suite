import { nextTick } from 'vue'
import type { Router } from 'vue-router'

export type PageSlide = 'forward' | 'back' | 'up' | 'down'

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
