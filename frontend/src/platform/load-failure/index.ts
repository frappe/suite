import { defineAsyncComponent, defineComponent, type Component } from 'vue'
import type { RouteLocationNormalized, Router } from 'vue-router'

export interface LoadFailureOptions {
  errorRoute: string
}

const RELOAD_KEY = 'suite:load-failure-reload'
const LEAVING_MS = 5000
let isLeaving = false

const STALE_CHUNK_MESSAGES = [
  'Unable to preload CSS',
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'error loading dynamically imported module',
  'ChunkLoadError',
] as const

function isStaleChunkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const text = `${error.name} ${error.message}`
  return STALE_CHUNK_MESSAGES.some((message) => text.includes(message))
}

export function installLoadFailureRecovery(
  router: Router,
  options: LoadFailureOptions,
): () => void {
  const removeErrorHandler = router.onError((error, to) =>
    recoverFromLoadFailure(router, error, to, options),
  )
  const removeAfterEach = router.afterEach((to, _from, failure) => {
    if (!failure && to.name !== options.errorRoute) forgetReload()
  })
  const onBeforeUnload = () => {
    isLeaving = true
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  return () => {
    window.removeEventListener('beforeunload', onBeforeUnload)
    removeErrorHandler()
    removeAfterEach()
  }
}

function retryIfStillHere(router: Router, recover: () => void): void {
  const from = router.currentRoute.value
  setTimeout(() => {
    isLeaving = false
    if (router.currentRoute.value === from) recover()
  }, LEAVING_MS)
}

export function recoverFromLoadFailure(
  router: Router,
  error: unknown,
  to: RouteLocationNormalized,
  options: LoadFailureOptions,
): void {
  if (isLeaving) {
    retryIfStillHere(router, () => recoverFromLoadFailure(router, error, to, options))
    return
  }
  console.error(`Could not load ${to.fullPath}`, error)
  if (to.name === options.errorRoute) return
  if (isStaleChunkError(error) && claimReload()) {
    window.location.assign(to.fullPath)
    return
  }
  void router.replace({ name: options.errorRoute, query: { redirect: to.fullPath } })
}

export function openLoadError(router: Router, options: LoadFailureOptions): void {
  if (isLeaving) {
    retryIfStillHere(router, () => openLoadError(router, options))
    return
  }
  const route = router.currentRoute.value
  if (route.name === options.errorRoute || route.matched.length === 0) return
  void router.replace({ name: options.errorRoute, query: { redirect: route.fullPath } })
}

function claimReload(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_KEY)) return false
    sessionStorage.setItem(RELOAD_KEY, '1')
    return true
  } catch {
    return false
  }
}

function forgetReload(): void {
  try {
    sessionStorage.removeItem(RELOAD_KEY)
  } catch {}
}

const PassThrough = defineComponent(
  (_props, { slots }) =>
    () =>
      slots.default?.(),
)

export function defineAsyncWrapper(
  load: () => Promise<Component>,
  onFailure?: () => void,
): Component {
  return defineAsyncComponent(() =>
    load().catch((error: unknown) => {
      console.error('Could not load a part of the page', error)
      onFailure?.()
      return PassThrough
    }),
  )
}
