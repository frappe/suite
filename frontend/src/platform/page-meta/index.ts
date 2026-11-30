import {
  getCurrentInstance,
  getCurrentScope,
  onActivated,
  onDeactivated,
  onScopeDispose,
  onUnmounted,
  watch,
} from 'vue'
import type { HistoryState, RouteLocationNormalizedLoaded, Router } from 'vue-router'

type TitleRegistration = {
  id: symbol
  active: boolean
  title: string
  order: number
}

const registrations: TitleRegistration[] = []
let routeTitle = ''
let order = 0
let installedRouter: Router | null = null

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

export function installPageMeta(router: Router): () => void {
  installedRouter = router
  applyRouteMeta(router.currentRoute.value, router.options.history.state)
  const remove = router.afterEach((to, _from, failure) => {
    if (!failure) applyRouteMeta(to, router.options.history.state)
  })
  return () => {
    remove()
    if (installedRouter === router) installedRouter = null
  }
}

export function usePageTitle(source: () => string): () => void {
  const registration: TitleRegistration = {
    id: Symbol('page-title'),
    active: true,
    title: source(),
    order: ++order,
  }
  registrations.push(registration)
  const stopWatch = watch(source, (title) => {
    registration.title = title
    registration.order = ++order
    renderTitle()
  })

  const activate = () => {
    registration.active = true
    registration.order = ++order
    renderTitle()
  }
  const deactivate = () => {
    registration.active = false
    renderTitle()
  }
  const release = once(() => {
    stopWatch()
    const index = registrations.findIndex(({ id }) => id === registration.id)
    if (index !== -1) registrations.splice(index, 1)
    renderTitle()
  })

  if (getCurrentInstance()) {
    onActivated(activate)
    onDeactivated(deactivate)
    onUnmounted(release)
  }
  if (getCurrentScope()) {
    onScopeDispose(release)
  }
  renderTitle()
  return release
}

export function applyRouteMeta(
  route: RouteLocationNormalizedLoaded,
  state: HistoryState = {},
): void {
  routeTitle = openingTitle(state) ?? (typeof route.meta.title === 'string' ? route.meta.title : '')
  renderTitle()
}

function renderTitle(): void {
  if (typeof document === 'undefined') return
  const override = registrations
    .filter(({ active, title }) => active && !!title)
    .sort((a, b) => b.order - a.order)[0]
  document.title = override?.title || routeTitle
}

function once(cleanup: () => void): () => void {
  let done = false
  return () => {
    if (done) return
    done = true
    cleanup()
  }
}
