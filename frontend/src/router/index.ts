import { nextTick } from 'vue'
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  START_LOCATION,
  type RouteLocationNormalizedLoaded,
  type RouteRecordNormalized,
} from 'vue-router'

import { api, client, writesSettled } from '@/api'
import { areaDefinitions, areaIsAvailable, areaTabIcon, findArea } from '@/composition/appRegistry'
import { signInDestination } from '@/composition/auth/destination'
import { takeLinkFragment } from '@/composition/linkFragment'
import { needsSiteSetup } from '@/composition/onboarding/onboarding'
import { redirectOldPath } from '@/composition/redirects'
import { areaPlaceholderNames, canonicalRoutes, routes } from '@/composition/routes'
import { saveDataEnabled } from '@/platform/data-saver'
import {
  installLoadFailureRecovery,
  recoverFromLoadFailure,
  type LoadFailureOptions,
} from '@/platform/load-failure'
import { handleLoadFailure } from '@/platform/load-failure/handled'
import { applyRouteMeta, installPageMeta } from '@/platform/page-meta'
import { installPwa, pageLoadNeededFor } from '@/platform/pwa'
import { rememberUse, usedRecently } from '@/platform/recent-use'
import { installScrollRestoration } from '@/platform/scroll-restoration'
import { useSession } from '@/platform/session'
import { trackNavigation } from '@/router/navigation'

const startPath = '/home'
const notFoundRoute = routes.at(-1)!
const routerRoutes = [
  { path: '/', name: 'suite-root', redirect: startPath },
  ...routes.slice(0, -1),
  { path: '/suite', name: 'suite-launcher', redirect: startPath },
  { path: '/suite/start', name: 'suite-start', redirect: startPath },
  notFoundRoute,
]

const router = createRouter({
  history: createWebHistory('/'),
  routes: routerRoutes,
})

const loadFailure: LoadFailureOptions = { errorRoute: 'app-load-error' }
const navigation = trackNavigation(router, {
  load: ensureAreaRoutesLoaded,
  onFailure: (error, to) => recoverFromLoadFailure(router, error, to, loadFailure),
})
export const pendingArea = navigation.pendingArea
const session = useSession()
const registeredAreas = new Set<string>()
const preloadedAreas = new Set<string>()

type OnboardingState = { isOnboarded: boolean; canOnboard: boolean }

const hasServerBoot =
  typeof window !== 'undefined' && typeof window.suite_is_onboarded !== 'undefined'
let onboardingStatePromise: Promise<OnboardingState> | undefined

function ensureOnboardingState(): OnboardingState | Promise<OnboardingState> {
  if (hasServerBoot) {
    return {
      isOnboarded: !!window.suite_is_onboarded,
      canOnboard: !!window.suite_can_onboard,
    }
  }
  if (!onboardingStatePromise) {
    onboardingStatePromise = client
      .query(api.suite.site.get)
      .then((state) => ({ isOnboarded: state.is_onboarded, canOnboard: state.can_onboard }))
      .catch(() => {
        onboardingStatePromise = undefined
        return { isOnboarded: true, canOnboard: false }
      })
  }
  return onboardingStatePromise
}

async function ensureAreaRoutesLoaded(areaId: string): Promise<void> {
  rememberUse(`area:${areaId}`)
  if (registeredAreas.has(areaId)) return
  const area = findArea(areaId)
  if (!area) return
  const routeModule = await area.loadRoutes()
  const seed = canonicalRoutes.find((route) => route.meta?.area === areaId)

  router.addRoute({
    path: area.to,
    name: `area-group-${areaId}`,
    component: () => import('@/shell/AppContainer.vue'),
    meta: { ...seed?.meta },
    children: routeModule.routes,
  })
  for (const name of areaPlaceholderNames(areaId)) {
    if (router.hasRoute(name)) router.removeRoute(name)
  }
  registeredAreas.add(areaId)
}

router.beforeEach(async (to, from) => {
  const withoutLink = takeLinkFragment(to)
  if (withoutLink) return withoutLink

  const moved = redirectOldPath(to, from)
  if (moved !== null) return moved

  if (isServerLinkPath(to.path) && from !== START_LOCATION) {
    window.location.assign(to.fullPath)
    return false
  }

  if (session.status.value === 'loading') await session.refresh()

  if (
    session.status.value === 'guest' &&
    isMailGuestPath(to.path) &&
    !registeredAreas.has('mail')
  ) {
    await ensureAreaRoutesLoaded('mail')
    return resumeAfterLoad(to)
  }

  if (session.status.value === 'guest' && areaPlaceholderId(to) === 'meet') {
    await ensureAreaRoutesLoaded('meet')
    return resumeAfterLoad(to)
  }

  const guestAreaId = areaPlaceholderId(to)
  if (session.status.value === 'guest' && to.meta.allowGuest && guestAreaId) {
    await ensureAreaRoutesLoaded(guestAreaId)
    return resumeAfterLoad(to)
  }

  if (session.status.value === 'guest') {
    if (to.meta.allowGuest) return true
    window.location.href = `/login?redirect-to=${encodeURIComponent(to.fullPath)}`
    return false
  }

  if (to.path.startsWith('/admin') && !session.capabilities.value.suiteAdmin) return '/home'
  const isVerifying = to.path === '/login' && !!new URLSearchParams(to.hash.slice(1)).get('verify')
  if (isVerifying) return true
  const joining = to.name === 'suite-join'
  if (session.user.value?.must_change_password === true) {
    return to.path === '/suite/welcome' || joining ? true : '/suite/welcome'
  }
  if (session.user.value?.security_enrollment_required === true) {
    return to.path === '/suite/security-setup' || joining ? true : '/suite/security-setup'
  }
  if (to.path === '/suite/security-setup') {
    return '/home'
  }
  if (to.path === '/login') {
    window.location.assign(signInDestination(to.query['redirect-to']))
    return false
  }

  if (!to.meta.allowGuest) {
    const onboarding = await ensureOnboardingState()
    const onSetupPage = to.path === '/suite/setup'
    if (needsSiteSetup(onboarding)) {
      if (session.user.value?.id === 'Administrator' && to.path.startsWith('/admin')) return true
      return onSetupPage ? true : '/suite/setup'
    } else if (onSetupPage) {
      return startPath
    }
  }

  if (session.user.value?.needs_welcome === true) {
    if (to.path !== '/suite/welcome' && !joining && !to.meta.allowGuest) return '/suite/welcome'
  } else if (to.path === '/suite/welcome') {
    return '/home'
  }

  const areaId = areaPlaceholderId(to)
  if (areaId) {
    const area = findArea(areaId)
    if (area && !areaIsAvailable(area, session) && !opensWithoutCapability(to.path)) return true
    if (from === START_LOCATION) {
      await ensureAreaRoutesLoaded(areaId)
      return resumeAfterLoad(to)
    }
    navigation.landBeforeLoad(to, areaId)
  }

  return true
})

installPageMeta(router, { routeIcon: (route) => areaTabIcon(route.meta.area) })
installScrollRestoration(router)
installLoadFailureRecovery(router, loadFailure)
installPwa(session, {
  path: () =>
    router.currentRoute.value === START_LOCATION
      ? window.location.pathname
      : router.currentRoute.value.path,
  open: (path) => void router.push(path),
  apps: areaDefinitions
    .filter((area) => area.installable)
    .map((area) => ({ id: area.id, scope: area.to })),
})
router.afterEach(async (to, from, failure) => {
  if (failure || from === START_LOCATION || !pageLoadNeededFor(to.path)) return
  await nextTick()
  await writesSettled()
  window.location.reload()
})

export function preloadPage(path: string): void {
  const resolved = router.resolve(path)
  const areaId = areaPlaceholderId(resolved)
  if (!areaId || registeredAreas.has(areaId) || preloadedAreas.has(areaId)) return
  const area = findArea(areaId)
  if (!area) return
  if (
    session.status.value === 'authenticated' &&
    !areaIsAvailable(area, session) &&
    !opensWithoutCapability(path)
  ) {
    return
  }
  if (
    session.status.value === 'guest' &&
    !resolved.meta.allowGuest &&
    !isMailGuestPath(path) &&
    areaId !== 'meet'
  ) {
    return
  }
  preloadedAreas.add(areaId)
  const forget = (error: unknown) => {
    handleLoadFailure(error)
    preloadedAreas.delete(areaId)
  }
  import('@/shell/AppContainer.vue').catch(forget)
  void area.loadRoutes().then(({ routes: children }) => {
    const matcher = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: area.to, children }],
    })
    for (const record of matcher.resolve(path).matched) {
      const component = record.components?.default
      if (typeof component === 'function') {
        // SAFETY: area route tables give a page as an object or a `() => import()` loader, never a functional component or class, so a function here is a loader.
        const load = component as () => Promise<unknown>
        load().catch(forget)
      }
    }
  }, forget)
}

export function preloadAvailableAreas(): void {
  if (typeof window === 'undefined') return
  if (session.status.value !== 'authenticated') return
  if (saveDataEnabled()) return

  const queue = areaDefinitions.filter(
    (area) =>
      areaIsAvailable(area, session) &&
      !registeredAreas.has(area.id) &&
      !preloadedAreas.has(area.id),
  )
  const recency = ({ id }: (typeof queue)[number]) => Number(usedRecently(`area:${id}`))
  queue.sort((first, second) => recency(second) - recency(first))

  const scheduleNext = () => {
    if (queue.length === 0) return
    scheduleIdle(() => {
      const next = queue.shift()
      if (next) preloadPage(next.to)
      scheduleNext()
    })
  }

  scheduleNext()
}

function scheduleIdle(callback: () => void): void {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => callback())
    return
  }
  window.setTimeout(callback, 1000)
}

function areaPlaceholderId(to: Pick<RouteLocationNormalizedLoaded, 'matched'>): string | null {
  const matched = to.matched.find((record) =>
    String(record.name ?? '').startsWith('area-placeholder-'),
  )
  return matched && typeof matched.meta.area === 'string' ? matched.meta.area : null
}

function resumeAfterLoad(to: RouteLocationNormalizedLoaded): string | false {
  return navigation.isSuperseded(to) ? false : to.fullPath
}

function isServerLinkPath(path: string): boolean {
  return /^\/(?:drive\/)?l\//.test(path)
}

function isMailGuestPath(path: string): boolean {
  return /^\/mail\/(?:login|signup(?:\/|$)|reset-password(?:\/|$)|mime-message\/)/.test(path)
}

function opensWithoutCapability(path: string): boolean {
  return isMailPathWithoutAccount(path) || isMeetingPath(path)
}

function isMailPathWithoutAccount(path: string): boolean {
  return /^\/mail\/mime-message\//.test(path)
}

function isMeetingPath(path: string): boolean {
  return /^\/meet\/(?!scheduled(?:\/|$)|recordings(?:\/|$))[^/]+\/?$/.test(path)
}

/** @deprecated Page metadata is installed through @/platform/page-meta. */
export function setDocumentTitle(
  to: RouteLocationNormalizedLoaded,
  from: RouteLocationNormalizedLoaded,
) {
  const view = to.matched.at(-1)
  if (!to.meta.title || (view && viewOf(view) === viewOf(from.matched.at(-1)))) return
  applyRouteMeta(to)
}

function viewOf(record?: RouteRecordNormalized) {
  return record?.components?.default ?? record
}

export { areaDefinitions }
export default router
