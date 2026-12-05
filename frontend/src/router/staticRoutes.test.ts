import { afterEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import { START_LOCATION, type RouteLocationNormalized } from 'vue-router'

import type { SessionUser } from '@/platform/session'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const state = vi.hoisted(() => {
  window.suite_is_onboarded = true
  window.suite_can_onboard = false
  return {
    status: fromPartial<'guest' | 'authenticated'>('authenticated'),
    user: fromPartial<SessionUser | null>(null),
    jmap: true,
    remembered: fromPartial<[token: string, node: string][]>([]),
  }
})

vi.mock('@/platform/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/session')>()
  const session = {
    status: {
      get value() {
        return state.status
      },
    },
    user: {
      get value() {
        return state.user
      },
    },
    capabilities: {
      get value() {
        return { jmap: state.jmap, systemManager: true }
      },
    },
    login: async () => {},
    logout: async () => {},
    refresh: async () => {},
    onLogout: () => () => {},
  }
  return { ...actual, useSession: () => session }
})

vi.mock('@/apps/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/drive')>()),
  rememberDriveLink: (token: string, node: string) => state.remembered.push([token, node]),
}))

const { default: router, preloadPage } = await import('./index')
const { findArea } = await import('@/composition/appRegistry')

async function settle(path: string, target = router): Promise<RouteLocationNormalized | undefined> {
  let settled: RouteLocationNormalized | undefined
  const remove = target.beforeEach((to) => {
    settled = to
    return false
  })
  try {
    await target.push(path)
  } finally {
    remove()
  }
  return settled
}

describe('first page preload', () => {
  afterEach(() => {
    state.status = 'authenticated'
    state.jmap = true
    vi.restoreAllMocks()
  })

  it('fetches the code of the page opened once per area, and nothing for a path outside an area', async () => {
    const recent = vi.fn(async () => ({ default: {} }))
    const myFiles = vi.fn(async () => ({ default: {} }))
    const files = findArea('files')!
    const loadRoutes = vi.spyOn(files, 'loadRoutes').mockResolvedValue(
      fromPartial<Awaited<ReturnType<typeof files.loadRoutes>>>({
        routes: [
          { path: '', component: myFiles },
          { path: 'recent', component: recent },
        ],
      }),
    )

    preloadPage('/drive/recent')
    preloadPage('/drive/recent')
    await vi.waitFor(() => expect(recent).toHaveBeenCalled())
    expect(loadRoutes).toHaveBeenCalledTimes(1)
    expect(myFiles).not.toHaveBeenCalled()

    loadRoutes.mockClear()
    preloadPage('/no/such/page')
    expect(loadRoutes).not.toHaveBeenCalled()
  })

  it('fetches the page again on the next hover after its code failed to load', async () => {
    const home = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: {} })
    const meet = findArea('meet')!
    vi.spyOn(meet, 'loadRoutes').mockResolvedValue(
      fromPartial<Awaited<ReturnType<typeof meet.loadRoutes>>>({
        routes: [{ path: '', component: home }],
      }),
    )

    preloadPage('/meet')
    await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve))

    preloadPage('/meet')
    await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(2))
  })

  it('skips areas the signed-in user cannot access and warms only available areas on idle', async () => {
    vi.resetModules()
    state.jmap = false
    const freshRouter = await import('./index')
    const freshRegistry = await import('@/composition/appRegistry')

    const idleQueue: IdleRequestCallback[] = []
    vi.stubGlobal('requestIdleCallback', (cb: IdleRequestCallback) => {
      idleQueue.push(cb)
      return idleQueue.length
    })

    const spies = new Map(
      freshRegistry.areaDefinitions.map((area) => [
        area.id,
        vi.spyOn(area, 'loadRoutes').mockResolvedValue({ routes: [] }),
      ]),
    )

    freshRouter.preloadPage('/calendar')
    expect(spies.get('calendar')).not.toHaveBeenCalled()

    freshRouter.preloadAvailableAreas()
    while (idleQueue.length > 0) {
      const next = idleQueue.shift()!
      next({ didTimeout: false, timeRemaining: () => 50 })
    }

    expect(spies.get('home')).toHaveBeenCalledTimes(1)
    expect(spies.get('files')).toHaveBeenCalledTimes(1)
    expect(spies.get('meet')).toHaveBeenCalledTimes(1)
    expect(spies.get('mail')).not.toHaveBeenCalled()
    expect(spies.get('calendar')).not.toHaveBeenCalled()
    expect(spies.get('people')).not.toHaveBeenCalled()

    vi.unstubAllGlobals()
    freshRouter.default.options.history.destroy()
  })
})

describe('suite route table', () => {
  let coldRouter: typeof router | undefined

  async function startCold() {
    vi.resetModules()
    coldRouter = (await import('./index')).default
    expect(coldRouter.currentRoute.value).toBe(START_LOCATION)
    return coldRouter
  }

  afterEach(() => {
    coldRouter?.options.history.destroy()
    coldRouter = undefined
    vi.restoreAllMocks()
    state.status = 'authenticated'
    state.user = null
    state.jmap = true
  })

  it.each([
    ['/drive', 'files'],
    ['/drive/f/node-1/slug', 'files'],
    ['/mail/login', 'mail'],
    ['/calendar', 'calendar'],
    ['/meet/room-1', 'meet'],
  ])('holds %s for the %s area before any navigation', (path, area) => {
    const resolved = router.resolve(path)
    expect(resolved.name).not.toBe('not-found')
    expect(resolved.meta.area).toBe(area)
  })

  it.each([
    ['/drive', 'files'],
    ['/calendar', 'calendar-root-shortcut'],
    ['/meet', 'meet-home'],
  ])('settles %s on its own route once the area loads', async (path, name) => {
    expect((await settle(path))?.name).toBe(name)
  })

  it('finds no page for an old Drive path the redirect table does not know', () => {
    expect(router.resolve('/drive/favourites').name).toBe('not-found')
  })

  it.each(['/meet/demo', '/mail/login', '/join/request-key'])(
    'lets a guest reach %s without a login redirect',
    async (path) => {
      state.status = 'guest'
      const settled = await settle(path)
      expect(settled?.path).toBe(path)
      expect(settled?.meta.allowGuest).toBe(true)
    },
  )

  it.each(['suite-start', 'suite-root', 'suite-launcher'])('sends %s to Home', (name) => {
    expect(redirectOf(router, name)).toBe('/home')
  })

  it('keeps Calendar on its entry route without a Mail account and opens the other areas', async () => {
    state.user = fromPartial<SessionUser>({ setup_required: true })
    state.jmap = false
    const target = await startCold()

    expect((await settle('/calendar', target))?.name).toBe('area-placeholder-calendar')
    expect((await settle('/drive', target))?.name).toBe('files')
    expect((await settle('/d/doc-1', target))?.path).toBe('/d/doc-1')
    expect((await settle('/suite/welcome', target))?.path).toBe('/home')
  })

  it('loads a shared folder for a guest on first navigation and asks for login on My files', async () => {
    state.status = 'guest'
    const target = await startCold()
    const path = '/drive/f/node-1/plans'
    expect(target.resolve(path).name).toBe('area-placeholder-files-folder')
    const folder = await settle(path, target)
    expect([folder?.name, folder?.meta.allowGuest]).toEqual(['files-folder', true])

    const location = { ...window.location }
    vi.spyOn(window, 'location', 'get').mockReturnValue(location)
    expect(await settle('/drive', target)).toBeUndefined()
    expect(location.href).toBe('/login?redirect-to=%2Fdrive')
  })

  it.each([
    ['needs_welcome', '/d/doc-1'],
    ['must_change_password', '/suite/welcome'],
  ])(
    'applies the Welcome, invitation, and document rules for %s',
    async (requiredStep, documentDestination) => {
      state.user = fromPartial<SessionUser>({ [requiredStep]: true })

      expect((await settle('/home'))?.path).toBe('/suite/welcome')
      expect((await settle('/suite/welcome'))?.path).toBe('/suite/welcome')
      expect((await settle('/join/request-key'))?.path).toBe('/join/request-key')
      expect((await settle('/d/doc-1'))?.path).toBe(documentDestination)
    },
  )
})

describe('area highlight while an area loads', () => {
  let cold: Awaited<typeof import('./index')> | undefined

  afterEach(() => {
    cold?.default.options.history.destroy()
    cold = undefined
    vi.restoreAllMocks()
  })

  async function startAtHome() {
    vi.resetModules()
    cold = await import('./index')
    const registry = await import('@/composition/appRegistry')
    vi.spyOn(registry.findArea('home')!, 'loadRoutes').mockResolvedValue({
      routes: [{ path: '', name: 'home', component: { render: () => null } }],
    })
    await cold.default.push('/home')
    const seen: (string | null)[] = []
    watch(cold.pendingArea, (area) => seen.push(area), { flush: 'sync' })
    const loading = (id: string) => {
      let finish: (failure?: Error) => void = () => {}
      vi.spyOn(registry.findArea(id)!, 'loadRoutes').mockReturnValue(
        new Promise((resolve, reject) => {
          finish = (failure) =>
            failure ? reject(failure) : resolve({ routes: [{ path: '', name: id, component: {} }] })
        }),
      )
      return (failure?: Error) => finish(failure)
    }
    return { router: cold.default, pendingArea: cold.pendingArea, seen, loading }
  }

  const settledArea = (router: typeof import('./index').default) =>
    router.currentRoute.value.meta.area

  it('marks the clicked area before its code loads and keeps it until the area opens', async () => {
    const { router, pendingArea, seen, loading } = await startAtHome()
    const finish = loading('files')

    const opening = router.push('/drive')
    await vi.waitFor(() => expect(pendingArea.value).toBe('files'))
    expect(settledArea(router)).toBe('home')

    finish()
    await opening
    expect(settledArea(router)).toBe('files')
    expect(seen).toEqual(['files', null])
  })

  it('ends on the last of two quick clicks while the first area is still loading', async () => {
    const { router, pendingArea, seen, loading } = await startAtHome()
    const finishMeet = loading('meet')
    const finishFiles = loading('files')

    const first = router.push('/meet')
    await vi.waitFor(() => expect(pendingArea.value).toBe('meet'))
    const second = router.push('/drive')
    await vi.waitFor(() => expect(pendingArea.value).toBe('files'))

    finishMeet()
    await first
    expect(pendingArea.value).toBe('files')
    finishFiles()
    await second
    expect(settledArea(router)).toBe('files')
    expect(seen).toEqual(['meet', 'files', null])
  })

  it('returns the highlight to the open area when the navigation is cancelled or fails', async () => {
    const { router, pendingArea, loading } = await startAtHome()
    loading('files')

    void router.push('/drive')
    await vi.waitFor(() => expect(pendingArea.value).toBe('files'))
    await router.push('/home')
    expect(pendingArea.value).toBeNull()
    expect(settledArea(router)).toBe('home')

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fail = loading('meet')
    const opening = router.push('/meet').catch((error: unknown) => error)
    await vi.waitFor(() => expect(pendingArea.value).toBe('meet'))
    fail(new Error('offline'))
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('app-load-error'))
    expect(pendingArea.value).toBeNull()
    expect(await opening).toEqual(new Error('offline'))
  })
})

describe('share links and shared items', () => {
  const TOKEN = 'L000000000000000000001'

  afterEach(() => {
    state.status = 'authenticated'
    state.remembered = []
    window.suite_is_onboarded = true
    window.suite_can_onboard = false
    vi.restoreAllMocks()
  })

  it.each(['guest', 'authenticated'] as const)(
    'seeds the link store and keeps no token in the URL for a %s',
    async (status) => {
      state.status = status
      const settled = await settle(`/d/doc-1?view=comments#link=${TOKEN}&x=1`)
      expect(settled?.fullPath).toBe('/d/doc-1?view=comments#x=1')
      expect(state.remembered).toEqual([[TOKEN, 'doc-1']])
    },
  )

  it('loads /l/<token> and /drive/l/<token> from the server on a click', async () => {
    await router.push('/d/doc-1')
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })

    await router.push(`/l/${TOKEN}`)
    await router.push(`/drive/l/${TOKEN}`)

    expect(assign.mock.calls).toEqual([[`/l/${TOKEN}`], [`/drive/l/${TOKEN}`]])
    expect(router.currentRoute.value.path).toBe('/d/doc-1')
  })

  it('opens a shared item on a site that is not set up, but sends area routes to setup', async () => {
    window.suite_is_onboarded = false
    window.suite_can_onboard = true
    expect((await settle('/d/doc-2'))?.path).toBe('/d/doc-2')
    expect((await settle('/home'))?.path).toBe('/suite/setup')
  })
})

function redirectOf(target: typeof router, name: string): unknown {
  const record = target.getRoutes().find((route) => route.name === name)!
  return record.redirect
}
