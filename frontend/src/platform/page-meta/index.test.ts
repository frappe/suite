import { fromPartial } from '@total-typescript/shoehorn'
import { colors } from 'frappe-ui/tailwind/tokens'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, effectScope, h, nextTick, ref } from 'vue'

import {
  applyRouteMeta,
  installPageMeta,
  newDocumentState,
  newDocumentType,
  openingTitleState,
  usePageIcon,
  usePageTitle,
} from './index'

function routeIn(area?: string) {
  return fromPartial<import('vue-router').RouteLocationNormalizedLoadedGeneric>({
    meta: area ? { area } : {},
  })
}

function router(route: ReturnType<typeof routeIn>) {
  return fromPartial<Parameters<typeof installPageMeta>[0]>({
    currentRoute: { value: route },
    options: { history: { state: {} } },
    afterEach: () => () => {},
  })
}

function faviconInk() {
  const href = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? ''
  if (!href.startsWith('data:image/svg+xml,')) return href
  const svg = decodeURIComponent(href.slice('data:image/svg+xml,'.length))
  return (
    svg.match(/stroke="(oklch\([^)]*\))"/)?.[1] ?? `${svg.match(/ color="([^"]*)"/)?.[1]} ${svg}`
  )
}

const escape = (text: string) => text.replace(/[()]/g, '\\$&')

const FolderIcon = defineComponent(
  () => () => h('svg', { viewBox: '0 0 24 24' }, [h('path', { d: 'M3 7h18' })]),
)

describe('page meta', () => {
  it('arbitrates title overrides and restores the route fallback', () => {
    applyRouteMeta(
      fromPartial<import('vue-router').RouteLocationNormalizedLoadedGeneric>({
        meta: { title: 'Files' },
      }),
    )
    expect(document.title).toBe('Files')

    const releaseFirst = usePageTitle(() => 'Folder')
    const releaseSecond = usePageTitle(() => 'Document')
    expect(document.title).toBe('Document')
    releaseSecond()
    expect(document.title).toBe('Folder')
    releaseFirst()
    expect(document.title).toBe('Files')
  })

  it('tracks a reactive view title and releases it with its Vue scope', async () => {
    applyRouteMeta(
      fromPartial<import('vue-router').RouteLocationNormalizedLoadedGeneric>({
        meta: { title: 'Files' },
      }),
    )
    const title = ref('Quarterly plan')
    const scope = effectScope()
    scope.run(() => usePageTitle(() => title.value))
    expect(document.title).toBe('Quarterly plan')
    title.value = 'Annual plan'
    await nextTick()
    expect(document.title).toBe('Annual plan')
    scope.stop()
    expect(document.title).toBe('Files')
  })

  it('applies route metadata only after successful navigation and removes its hook', () => {
    let afterEach:
      | ((
          to: { meta: Record<string, unknown> },
          from: Record<string, unknown>,
          failure?: unknown,
        ) => void)
      | undefined
    const remove = vi.fn()
    const router = {
      currentRoute: { value: { meta: { title: 'Home' } } },
      options: { history: { state: {} } },
      afterEach: vi.fn((handler) => {
        afterEach = handler
        return remove
      }),
    }
    const uninstall = installPageMeta(fromPartial<Parameters<typeof installPageMeta>[0]>(router))
    expect(document.title).toBe('Home')
    afterEach?.({ meta: { title: 'Ignored' } }, {}, new Error('cancelled'))
    expect(document.title).toBe('Home')
    afterEach?.({ meta: { title: 'Document' } }, {})
    expect(document.title).toBe('Document')
    uninstall()
    expect(remove).toHaveBeenCalledOnce()
  })

  it('names the page from its history entry until the page names itself', () => {
    applyRouteMeta(
      fromPartial<import('vue-router').RouteLocationNormalizedLoadedGeneric>({
        meta: { title: 'Opening…' },
      }),
      openingTitleState('Q3 plan'),
    )
    expect(document.title).toBe('Q3 plan')
    const release = usePageTitle(() => 'Q3 plan (renamed)')
    expect(document.title).toBe('Q3 plan (renamed)')
    release()
    applyRouteMeta(
      fromPartial<import('vue-router').RouteLocationNormalizedLoadedGeneric>({
        meta: { title: 'Opening…' },
      }),
      openingTitleState(''),
    )
    expect(document.title).toBe('Opening…')
  })

  it('marks a document just created for ten seconds only', () => {
    const state = newDocumentState('Writer Document', 1_000)
    expect(newDocumentType(state, 1_000)).toBe('Writer Document')
    expect(newDocumentType(state, 10_999)).toBe('Writer Document')
    expect(newDocumentType(state, 11_000)).toBeNull()
    expect(newDocumentType({}, 1_000)).toBeNull()
    expect(newDocumentType({ newDocument: 'Writer Document' }, 1_000)).toBeNull()
  })

  it("shows a document's icon, else its area's icon, else the Suite logo as the favicon", () => {
    document.head.innerHTML = '<link rel="icon" href="/suite-logo.svg">'
    const uninstall = installPageMeta(router(routeIn('drive')), {
      routeIcon: (route) =>
        route.meta.area === 'drive'
          ? { icon: FolderIcon }
          : route.meta.area === 'mail'
            ? { icon: FolderIcon, ink: 'blue' }
            : undefined,
    })
    const folder = faviconInk()
    expect(folder).toMatch(/^#383838 .*<path d="M3 7h18"/)

    const releaseWriter = usePageIcon(() => 'writer')
    expect(faviconInk()).toBe(colors.light.blue[800])
    const releaseSheet = usePageIcon(() => 'sheets')
    expect(faviconInk()).toBe(colors.light.green[800])
    releaseSheet()
    expect(faviconInk()).toBe(colors.light.blue[800])
    releaseWriter()
    expect(faviconInk()).toBe(folder)

    applyRouteMeta(routeIn('home'))
    expect(faviconInk()).toBe('/suite-logo.svg')
    applyRouteMeta(routeIn('mail'))
    expect(faviconInk()).toMatch(new RegExp(`^${escape(colors.light.blue[800])} `))
    applyRouteMeta(routeIn('drive'))
    expect(faviconInk()).toBe(folder)

    const releaseAfterUninstall = usePageIcon(() => 'writer')
    uninstall()
    expect(faviconInk()).toBe('/suite-logo.svg')
    releaseAfterUninstall()
  })

  it('switches the favicon with the OS colour scheme so Safari gets dark favicons too', () => {
    document.head.innerHTML = '<link rel="icon" href="/suite-logo.svg">'
    let dark = true
    const listeners = new Set<() => void>()
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn(() =>
      fromPartial<MediaQueryList>({
        get matches() {
          return dark
        },
        addEventListener: (_event: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_event: string, fn: () => void) => listeners.delete(fn),
      }),
    )
    try {
      const uninstall = installPageMeta(router(routeIn('drive')), {
        routeIcon: () => ({ icon: FolderIcon }),
      })
      expect(faviconInk()).toMatch(/^#e2e2e2 /)
      const releaseSheet = usePageIcon(() => 'sheets')
      expect(faviconInk()).toBe(colors.dark.green[200])

      dark = false
      for (const listener of listeners) listener()
      expect(faviconInk()).toBe(colors.light.green[800])

      releaseSheet()
      expect(faviconInk()).toMatch(/^#383838 /)
      uninstall()
      expect(listeners.size).toBe(0)
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
