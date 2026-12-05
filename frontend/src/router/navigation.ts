import { shallowReadonly, shallowRef, type ShallowRef } from 'vue'
import {
  isNavigationFailure,
  NavigationFailureType,
  START_LOCATION,
  type RouteLocationNormalized,
  type Router,
} from 'vue-router'

interface AreaLoading {
  load: (areaId: string) => Promise<void>
  onFailure: (error: unknown, to: RouteLocationNormalized) => void
}

interface NavigationTracker {
  pendingArea: Readonly<ShallowRef<string | null>>
  isSuperseded: (to: RouteLocationNormalized) => boolean
  landBeforeLoad: (to: RouteLocationNormalized, areaId: string) => void
}

export function trackNavigation(router: Router, areaLoading: AreaLoading): NavigationTracker {
  const pendingArea = shallowRef<string | null>(null)
  const landedBeforeLoad = new WeakMap<RouteLocationNormalized, string>()
  let lastStarted: RouteLocationNormalized | null = null
  let lastReportedError: unknown

  const isSuperseded = (to: RouteLocationNormalized) => to !== lastStarted

  router.beforeEach((to, from) => {
    lastStarted = to
    if (from !== START_LOCATION) pendingArea.value = areaOf(to)
  })
  router.afterEach((to, _from, failure) => {
    if (to === lastStarted || isNavigationFailure(failure, NavigationFailureType.duplicated)) {
      pendingArea.value = null
    }
    const areaId = landedBeforeLoad.get(to)
    landedBeforeLoad.delete(to)
    if (areaId && !failure) openAfterLoad(to, areaId)
  })
  router.onError((error, to) => {
    lastReportedError = error
    if (to === lastStarted) pendingArea.value = null
  })

  function openAfterLoad(to: RouteLocationNormalized, areaId: string) {
    areaLoading.load(areaId).then(
      () => {
        if (isSuperseded(to)) return
        router.replace(to.fullPath).catch((error: unknown) => {
          if (isNavigationFailure(error) || error === lastReportedError) return
          if (lastStarted?.fullPath === to.fullPath) areaLoading.onFailure(error, to)
        })
      },
      (error: unknown) => {
        if (!isSuperseded(to)) areaLoading.onFailure(error, to)
      },
    )
  }

  return {
    pendingArea: shallowReadonly(pendingArea),
    isSuperseded,
    landBeforeLoad: (to, areaId) => landedBeforeLoad.set(to, areaId),
  }
}

function areaOf(to: RouteLocationNormalized): string | null {
  return typeof to.meta.area === 'string' ? to.meta.area : null
}
