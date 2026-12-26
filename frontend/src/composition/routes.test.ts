import { DesktopShell } from 'frappe-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { DOCUMENT_VIEW_SEGMENTS, driveNodeRoute } from '@/apps/drive'
import { canonicalRoutes, routes } from '@/composition/routes'
import { AreaSidebarTarget } from '@/platform/area-sidebar'
import { installLoadFailureRecovery } from '@/platform/load-failure'
import { shellPhoneChromeRequested } from '@/platform/phone-chrome'
import { useScreenSize } from '@/platform/phone-width'

const phone = vi.hoisted(() => ({ isMobile: { value: false } }))
vi.mock('@/shell/useIsMobile', () => phone)

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('@/platform/testing/frappe-ui-shell')).withShellComponents(importOriginal),
)

describe('canonical route metadata', () => {
  it('declares a frame and scroll owner on every canonical route', () => {
    for (const route of canonicalRoutes) {
      expect(route.meta?.frame, String(route.path)).toMatch(/^(shell|none)$/)
      expect(route.meta?.scroll, String(route.path)).toMatch(/^(shell|content)$/)
    }
  })

  it('names the recovery copies page before its routes load', () => {
    const recovery = canonicalRoutes.find((route) => route.path === '/drive/recovery')
    expect(recovery?.meta?.title).toBe('Recovery copies')
  })

  it.each(['mail', 'calendar', 'people', 'meet'])('renders %s in the shell', (area) => {
    expect(canonicalRoutes.find((route) => route.meta?.area === area)?.meta?.frame).toBe('shell')
  })
})

describe('an area whose code is still loading', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => cleanup?.())

  async function land(path: string) {
    const router = createRouter({ history: createMemoryHistory(), routes: canonicalRoutes })
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () =>
        h(
          DesktopShell,
          { scroll: false },
          { sidebar: () => h(AreaSidebarTarget), default: () => h(RouterView) },
        ),
    })
    app.use(router)
    app.mount(root)
    cleanup = () => {
      cleanup = undefined
      app.unmount()
      root.remove()
    }
    await router.push(path)
    await nextTick()
    return root
  }

  it.each([
    ['/mail', 'mail', 'Mail', 'list'],
    ['/calendar', 'calendar', 'Calendar', 'calendar'],
    ['/contacts', 'people', 'Contacts', 'list'],
    ['/drive', 'files', 'Drive', 'list'],
    ['/admin', 'admin', 'Suite Admin', 'list'],
  ])('frames %s with its sidebar and pane skeletons', async (path, area, title, pane) => {
    const root = await land(path)

    const sidebar = root.querySelector(`#suite-area-sidebar [data-area-sidebar="${area}"]`)
    expect(sidebar?.getAttribute('aria-label')).toBe(title)
    expect(sidebar?.querySelector('[data-area-sidebar-skeleton]')).not.toBeNull()
    const frame = root.querySelector(`[data-area-frame-skeleton="${area}"]`)
    expect(frame?.getAttribute('role')).toBe('status')
    expect(frame?.getAttribute('data-pane')).toBe(pane)
  })

  it('draws the phone title header and unpadded calendar on phones, and keeps desktop headers from sm up', async () => {
    const mail = await land('/mail')
    expect(mail.querySelector('[data-phone-header]')?.classList).toContain('sm:hidden')
    expect(mail.querySelector('header')?.classList).toContain('hidden')
    cleanup?.()

    const calendar = await land('/calendar')
    expect(calendar.querySelector('[data-phone-header]')?.classList).toContain('h-14')
    const surface = calendar.querySelector('[data-calendar-surface]')
    expect(surface?.classList).toContain('sm:p-4')
    expect(surface?.classList).not.toContain('p-4')
    cleanup?.()

    const people = await land('/contacts')
    expect(people.querySelector('[data-phone-header]')).toBeNull()
  })

  it('keeps the shell phone navigation on a loading Mail list but not on a loading message', async () => {
    const { isMobile } = useScreenSize()
    isMobile.value = true
    try {
      for (const path of [
        '/mail/account/me/mailbox/inbox',
        '/mail/account/me/outbox',
        '/mail/account/me/outbox/submission-1',
        '/mail/account/me/profile',
        '/mail/not-ready',
      ]) {
        await land(path)
        expect(shellPhoneChromeRequested.value, path).toBe(true)
        cleanup?.()
        expect(shellPhoneChromeRequested.value).toBe(false)
      }

      await land('/mail/account/me/mailbox/inbox/thread-1')
      expect(shellPhoneChromeRequested.value).toBe(false)
    } finally {
      isMobile.value = false
    }
  })

  it.each([
    ['/meet', 'meet', 'Meet'],
    ['/home', 'home', 'Home'],
  ])('frames %s as a titled page without a sidebar', async (path, area, title) => {
    const root = await land(path)

    expect(root.querySelector('[data-area-sidebar]')).toBeNull()
    expect(
      root.querySelector(`[data-area-frame-skeleton="${area}"]`)?.getAttribute('data-pane'),
    ).toBe('page')
    expect(root.querySelector('[data-slot="desktop-shell-content"]')?.textContent).toContain(title)
  })
})

describe('the notifications page', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })

  it('opens at /notifications in the shell, for signed-in people only', () => {
    const page = router.resolve('/notifications')
    expect(page.name).toBe('notifications')
    expect(page.meta.frame).toBe('shell')
    expect(page.meta.allowGuest).not.toBe(true)
  })
})

describe('document routes', () => {
  const router = createRouter({ history: createMemoryHistory(), routes: canonicalRoutes })

  it('opens the slideshow at /present and the document at any other slug', () => {
    expect(router.resolve('/d/n1/present').name).toBe('slides-slideshow')
    expect(router.resolve('/d/n1/q3-review').name).toBe('document-host')
    expect(router.resolve('/d/n1').name).toBe('document-host')
  })

  it('admits guests to a slideshow', () => {
    expect(router.resolve('/d/n1/present').meta.allowGuest).toBe(true)
  })

  it.each(['Present', 'PRESENT!'])('opens a document titled %s in the document', (title) => {
    expect(router.resolve(driveNodeRoute('n1', title)).name).toBe('document-host')
  })

  it('keeps the slug of a title that only starts with a view', () => {
    expect(router.resolve(driveNodeRoute('n1', 'Present plan')).path).toBe('/d/n1/present-plan')
  })

  it('reserves every view segment under a document', () => {
    const document = canonicalRoutes.find((route) => route.path === '/d/:node')
    const views = document?.children
      ?.map((child) => child.path)
      .filter((path) => !path.startsWith(':'))
    expect(views?.length).toBeGreaterThan(0)
    expect(DOCUMENT_VIEW_SEGMENTS).toEqual(expect.arrayContaining(views ?? []))
  })
})

describe('a page whose code fails to load', () => {
  const assign = vi.fn()
  let cleanup: (() => void) | undefined

  afterEach(() => {
    cleanup?.()
    sessionStorage.clear()
    assign.mockReset()
    vi.unstubAllGlobals()
    phone.isMobile.value = false
  })

  function mountRouter(failure: Error) {
    vi.stubGlobal('location', { assign })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/broken', component: () => Promise.reject(failure) },
        { path: '/mail', component: () => Promise.reject(failure) },
        { path: '/working', component: { render: () => h('p', 'Working page') } },
        ...routes,
      ],
    })
    installLoadFailureRecovery(router, { errorRoute: 'app-load-error' })
    const root = document.createElement('div')
    const app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.mount(root)
    cleanup = () => app.unmount()
    return { router, root }
  }

  const button = (root: Element, label: string) =>
    [...root.querySelectorAll('button')].find((each) => each.textContent?.trim() === label)

  async function open(router: ReturnType<typeof mountRouter>['router'], path: string) {
    await router.push(path).catch(() => {})
    await vi.waitFor(() => expect(router.currentRoute.value.matched.length).toBeGreaterThan(0))
    await nextTick()
  }

  it('says so and offers a reload of the page it was opening', async () => {
    const { router, root } = mountRouter(new TypeError('Failed to fetch'))
    await open(router, '/broken?tab=2')

    expect(router.currentRoute.value.name).toBe('app-load-error')
    expect(root.textContent).toContain('This page did not load')
    const reload = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Reload')
    reload?.click()
    expect(assign).toHaveBeenCalledWith('/broken?tab=2')
  })

  it('refuses off-origin redirect query values on reload', async () => {
    const { router, root } = mountRouter(new TypeError('Failed to fetch'))
    for (const malicious of [
      '/\\evil.example',
      '//evil.example',
      '/\t/evil.example',
      '/.//evil.example/x',
      '/.///evil.example',
      '/a/..//evil.example',
      '/%2e//evil.example',
      '/.\\\\evil.example',
      '/foo/../\\evil.example',
      '//suite.invalid//evil.example',
      'https://evil.example/phish',
    ]) {
      assign.mockReset()
      await open(router, `/suite/load-error?redirect=${encodeURIComponent(malicious)}`)
      button(root, 'Reload')?.click()
      expect(assign).toHaveBeenCalledWith('/home')
      const assigned = String(assign.mock.calls[0]?.[0])
      expect(new URL(assigned, 'https://suite.test').origin).toBe('https://suite.test')
    }
  })

  it('reloads once by itself when a deploy removed its chunk, then says so', async () => {
    const stale = new TypeError(
      'Failed to fetch dynamically imported module: https://suite.test/assets/Page-1a2b.js',
    )
    const { router, root } = mountRouter(stale)

    await router.push('/broken').catch(() => {})
    expect(assign).toHaveBeenCalledExactlyOnceWith('/broken')

    await open(router, '/broken')
    expect(assign).toHaveBeenCalledOnce()
    expect(root.textContent).toContain('This page did not load')
  })

  it('reloads once by itself when a deploy removed its stylesheet', async () => {
    const stale = new Error('Unable to preload CSS for /assets/Page-1a2b.css')
    const { router } = mountRouter(stale)

    await router.push('/broken').catch(() => {})

    expect(assign).toHaveBeenCalledExactlyOnceWith('/broken')
  })

  it('reloads by itself again after a page has loaded since', async () => {
    const stale = new TypeError('Importing a module script failed.')
    const { router } = mountRouter(stale)

    await router.push('/broken').catch(() => {})
    await open(router, '/working')
    await router.push('/broken').catch(() => {})

    expect(assign).toHaveBeenCalledTimes(2)
  })

  it('keeps a phone in the app it was in, away from the Suite', async () => {
    phone.isMobile.value = true
    const { router, root } = mountRouter(new TypeError('Failed to fetch'))

    await open(router, '/mail?compose=1')
    button(root, 'Go to Home')?.click()
    expect(assign).toHaveBeenLastCalledWith('/mail')

    cleanup?.()
    const other = mountRouter(new TypeError('Failed to fetch'))
    await open(other.router, '/broken')
    button(other.root, 'Go to Home')?.click()
    expect(assign).toHaveBeenLastCalledWith('/home')
  })
})
