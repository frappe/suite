import {
  getCurrentInstance,
  getCurrentScope,
  onActivated,
  onDeactivated,
  onScopeDispose,
  onUnmounted,
  watch,
  type Component,
} from 'vue'
import type { HistoryState, RouteLocationNormalizedLoaded, Router } from 'vue-router'

import {
  appFaviconHref,
  componentFaviconHref,
  type AppIconName,
  type FaviconInk,
} from '@/platform/app-icons'

type Registration<T> = {
  id: symbol
  active: boolean
  value: T
  order: number
}

let order = 0
let installedRouter: Router | null = null
let routeTitle = ''
let routeIconOf: RouteIcon = () => undefined
let routeIcon: TabIcon | undefined
let suiteFavicon: string | null = null

function overrides<T>(isSet: (value: T) => boolean, render: () => void) {
  const registrations: Registration<T>[] = []

  function current(): T | undefined {
    return registrations
      .filter(({ active, value }) => active && isSet(value))
      .sort((a, b) => b.order - a.order)[0]?.value
  }

  function register(source: () => T): () => void {
    const registration: Registration<T> = {
      id: Symbol('page-meta'),
      active: true,
      value: source(),
      order: ++order,
    }
    registrations.push(registration)
    const stopWatch = watch(source, (value) => {
      registration.value = value
      registration.order = ++order
      render()
    })

    const activate = () => {
      registration.active = true
      registration.order = ++order
      render()
    }
    const deactivate = () => {
      registration.active = false
      render()
    }
    const release = once(() => {
      stopWatch()
      const index = registrations.findIndex(({ id }) => id === registration.id)
      if (index !== -1) registrations.splice(index, 1)
      render()
    })

    if (getCurrentInstance()) {
      onActivated(activate)
      onDeactivated(deactivate)
      onUnmounted(release)
    }
    if (getCurrentScope()) {
      onScopeDispose(release)
    }
    render()
    return release
  }

  return { current, register }
}

const titles = overrides<string>((title) => !!title, renderTitle)
const icons = overrides<AppIconName | null | undefined>((icon) => !!icon, renderIcon)

const OPENING_TITLE = 'pageTitle'

export function openingTitleState(title: string): HistoryState {
  return title ? { [OPENING_TITLE]: title } : {}
}

export function openingTitle(state: HistoryState): string | null {
  const title = state[OPENING_TITLE]
  return typeof title === 'string' && title ? title : null
}

const MENTIONED_BY = 'mentionedBy'

export function mentionedByState(name: string): HistoryState {
  return name ? { [MENTIONED_BY]: name } : {}
}

export function mentionedBy(state: HistoryState): string | null {
  const name = state[MENTIONED_BY]
  return typeof name === 'string' && name ? name : null
}

const NEW_DOCUMENT = 'newDocument'
const NEW_DOCUMENT_MS = 10_000

export function newDocumentState(contentDoctype: string, now = Date.now()): HistoryState {
  return { [NEW_DOCUMENT]: { contentDoctype, at: now } }
}

export function newDocumentType(state: HistoryState, now = Date.now()): string | null {
  const mark = state[NEW_DOCUMENT]
  if (!mark || typeof mark !== 'object' || Array.isArray(mark)) return null
  const { contentDoctype, at } = mark
  if (typeof contentDoctype !== 'string' || typeof at !== 'number') return null
  return now - at < NEW_DOCUMENT_MS ? contentDoctype : null
}

export function appDocumentTitle(pageTitle: string | undefined, appName: string) {
  const title = pageTitle?.trim()
  if (!title || title === appName || title === `Frappe ${appName}`) return appName
  if (title.endsWith(` | ${appName}`)) return title
  return `${title} | ${appName}`
}

export function appPageMeta(pageTitle: string | undefined, appName: string) {
  return { title: appDocumentTitle(pageTitle, appName) }
}

/** An icon component for the browser tab, drawn in `ink`, which defaults to gray. */
export interface TabIcon {
  icon: Component
  ink?: FaviconInk
}

/** The icon a route shows in the browser tab when no view sets one, such as its area's icon. */
export type RouteIcon = (route: RouteLocationNormalizedLoaded) => TabIcon | undefined

export function installPageMeta(
  router: Router,
  { routeIcon: iconOf = () => undefined }: { routeIcon?: RouteIcon } = {},
): () => void {
  installedRouter = router
  routeIconOf = iconOf
  applyRouteMeta(router.currentRoute.value, router.options.history.state)
  const remove = router.afterEach((to, _from, failure) => {
    if (!failure) applyRouteMeta(to, router.options.history.state)
  })
  const schemeQuery = systemDarkQuery()
  const onSchemeChange = () => renderIcon()
  schemeQuery?.addEventListener('change', onSchemeChange)
  return () => {
    remove()
    schemeQuery?.removeEventListener('change', onSchemeChange)
    if (installedRouter === router) installedRouter = null
    routeIconOf = () => undefined
    routeIcon = undefined
    if (typeof document !== 'undefined' && suiteFavicon) {
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
      if (link && link.getAttribute('href') !== suiteFavicon) {
        link.setAttribute('href', suiteFavicon)
      }
    }
    suiteFavicon = null
  }
}

export function usePageTitle(source: () => string): () => void {
  return titles.register(source)
}

export function usePageIcon(source: () => AppIconName | null | undefined): () => void {
  return icons.register(source)
}

export function applyRouteMeta(
  route: RouteLocationNormalizedLoaded,
  state: HistoryState = {},
): void {
  routeTitle = openingTitle(state) ?? (typeof route.meta.title === 'string' ? route.meta.title : '')
  routeIcon = routeIconOf(route)
  renderTitle()
  renderIcon()
}

function renderTitle(): void {
  if (typeof document === 'undefined') return
  document.title = titles.current() || routeTitle
}

function systemDarkQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  return window.matchMedia('(prefers-color-scheme: dark)')
}

function renderIcon(): void {
  if (typeof document === 'undefined') return
  const link = faviconLink()
  suiteFavicon ??= link.getAttribute('href')
  const theme = systemDarkQuery()?.matches ? 'dark' : 'light'
  const icon = icons.current()
  const href =
    (icon && appFaviconHref(icon, theme)) ||
    (routeIcon && componentFaviconHref(routeIcon.icon, theme, routeIcon.ink)) ||
    suiteFavicon
  if (href && link.getAttribute('href') !== href) link.setAttribute('href', href)
}

function faviconLink(): HTMLLinkElement {
  const existing = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (existing) return existing
  const link = document.createElement('link')
  link.rel = 'icon'
  document.head.append(link)
  return link
}

function once(cleanup: () => void): () => void {
  let done = false
  return () => {
    if (done) return
    done = true
    cleanup()
  }
}
