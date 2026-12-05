import { shallowReadonly, shallowRef, type ShallowRef } from 'vue'
import {
  isNavigationFailure,
  NavigationFailureType,
  START_LOCATION,
  type RouteLocationNormalized,
  type Router,
} from 'vue-router'

interface NavigationTracker {
  pendingArea: Readonly<ShallowRef<string | null>>
  isSuperseded: (to: RouteLocationNormalized) => boolean
}

export function trackNavigation(router: Router): NavigationTracker {
  const pendingArea = shallowRef<string | null>(null)
  let latest: RouteLocationNormalized | null = null

  router.beforeEach((to, from) => {
    latest = to
    if (from !== START_LOCATION) pendingArea.value = areaOf(to)
  })
  router.afterEach((to, _from, failure) => {
    if (to === latest || isNavigationFailure(failure, NavigationFailureType.duplicated)) settle()
  })
  router.onError((_error, to) => {
    if (to === latest) settle()
  })

  function settle() {
    latest = null
    pendingArea.value = null
  }

  return {
    pendingArea: shallowReadonly(pendingArea),
    isSuperseded: (to) => to !== latest,
  }
}

function areaOf(to: RouteLocationNormalized): string | null {
  return typeof to.meta.area === 'string' ? to.meta.area : null
}
