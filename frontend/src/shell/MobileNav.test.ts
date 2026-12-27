import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { AreaSidebar } from '@/platform/area-sidebar'
import { owningAreaId, type AreaDefinition } from '@/platform/contracts'
import { accountSheetAreas } from '@/shell/accountMenu'
import AccountSheet from '@/shell/AccountSheet.vue'
import { AREA_PROGRESS_KEY, type AreaProgressSource } from '@/shell/areaProgress'
import MobileNav from '@/shell/MobileNav.vue'

vi.hoisted(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }),
  })
})

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passthrough = defineComponent({
    inheritAttrs: false,
    setup:
      (_props, { attrs, slots }) =>
      () =>
        h('div', attrs, slots.default?.()),
  })
  return {
    MobileNav: (
      await import('../../../node_modules/frappe-ui/src/components/MobileNav/MobileNav.vue')
    ).default,
    MobileNavItem: (
      await import('../../../node_modules/frappe-ui/src/components/MobileNav/MobileNavItem.vue')
    ).default,
    BottomSheet: (
      await import('../../../node_modules/frappe-ui/src/components/BottomSheet/BottomSheet.vue')
    ).default,
    SidebarItem: (
      await import('../../../node_modules/frappe-ui/src/components/Sidebar/SidebarItem.vue')
    ).default,
    Avatar: passthrough,
    KeyboardShortcut: passthrough,
    ScrollArea: passthrough,
    Sidebar: passthrough,
    Skeleton: passthrough,
    TabButtons: passthrough,
  }
})

vi.mock('@/api', () => ({ api: { suite: { account: {} } }, useQuery: () => ({ data: null }) }))

const icon = defineComponent({ setup: () => () => h('span') })
const area = (id: string, label: string, to = `/${id}`) => ({
  id,
  label: () => label,
  icon,
  to,
  skeleton: { pane: 'list' as const },
  loadRoutes: vi.fn(),
})
const areas: AreaDefinition[] = [
  area('home', 'Home'),
  area('files', 'Drive', '/drive'),
  { ...area('mail', 'Mail'), phonePlacement: 'account', menuIcon: 'lucide-mail' },
  { ...area('calendar', 'Calendar'), phonePlacement: 'account', menuIcon: 'lucide-calendar' },
  { ...area('people', 'Contacts'), placement: 'nested', parent: 'mail' },
]

const FilesPage = defineComponent({
  setup: () => () =>
    h(AreaSidebar, { area: 'files', title: 'Drive' }, () =>
      h('a', { 'data-files-panel': '' }, 'Starred'),
    ),
})
const DocumentPage = defineComponent({ setup: () => () => h('div', 'Document') })

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

async function mountAt(path: string, progress?: AreaProgressSource, openingArea?: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/home', component: { render: () => h('div', 'Home') }, meta: { area: 'home' } },
      { path: '/drive/:view?', component: FilesPage, meta: { area: 'files' } },
      { path: '/d/:node', component: DocumentPage, meta: { area: 'files' } },
      { path: '/mail', component: { render: () => h('div', 'Mail') }, meta: { area: 'mail' } },
      {
        path: '/contacts',
        component: { render: () => h('div', 'Contacts') },
        meta: { area: 'people' },
      },
    ],
  })
  await router.push(path)
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () => [
      h(RouterView),
      h(MobileNav, {
        areas,
        activeArea: openingArea ?? router.currentRoute.value.meta.area,
      }),
    ],
  })
  app.use(router)
  if (progress) app.provide(AREA_PROGRESS_KEY, progress)
  app.mount(root)
  await router.isReady()
  await nextTick()
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const item = (label: string) =>
    root.querySelector<HTMLElement>(`[data-slot="mobile-nav-item"][aria-label="${label}"]`)!
  return { router, root, item }
}

describe('phone bottom nav', () => {
  it("moves to another area, and opens the active area's sidebar sheet", async () => {
    const { router, item } = await mountAt('/drive/starred')

    expect(item('Home').getAttribute('href')).toBe('/home')
    expect(item('Account')).not.toBeNull()

    item('Drive').click()
    await vi.waitFor(() =>
      expect(document.body.querySelector("[role='dialog'] [data-files-panel]")).not.toBeNull(),
    )
    expect(router.currentRoute.value.fullPath).toBe('/drive/starred')

    item('Home').click()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/home'))
  })

  it('leaves out the areas nested in another area or, on a phone, placed in the account sheet', async () => {
    const { item } = await mountAt('/home')
    expect(item('Home')).not.toBeNull()
    expect(item('Contacts')).toBeNull()
    expect(item('Mail')).toBeNull()
    expect(item('Account').dataset.state).toBe('inactive')
  })

  it('lights Account in the bottom bar and Mail in the account sheet while inside Contacts', async () => {
    const { item, router } = await mountAt('/contacts')
    expect(item('Account').dataset.state).toBe('active')

    const sheetRoot = document.createElement('div')
    document.body.appendChild(sheetRoot)
    const sheetApp = createApp({
      setup: () => () =>
        h(AccountSheet, {
          open: true,
          areas: accountSheetAreas(areas),
          activeArea: owningAreaId(areas, 'people'),
          badges: {},
        }),
    })
    sheetApp.use(router)
    sheetApp.mount(sheetRoot)
    await nextTick()
    try {
      const sheetItems = [
        ...document.body.querySelectorAll<HTMLElement>('[data-slot="sidebar-item"]'),
      ]
      const stateOf = (label: string) =>
        sheetItems.find((el) => el.textContent?.trim() === label)?.dataset.state
      expect(stateOf('Mail')).toBe('active')
      expect(stateOf('Calendar')).toBe('inactive')
    } finally {
      sheetApp.unmount()
      sheetRoot.remove()
    }
  })

  it('highlights the area being opened, and a tap meanwhile never opens the shown page sidebar', async () => {
    const { router, item } = await mountAt('/drive/starred', undefined, 'home')
    expect(item('Home').dataset.state).toBe('active')
    expect(item('Drive').dataset.state).toBe('inactive')

    item('Drive').click()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/drive'))
    expect(document.body.querySelector("[role='dialog'] [data-files-panel]")).toBeNull()
  })

  it('navigates to the area when the active page draws no sidebar', async () => {
    const { router, item } = await mountAt('/d/node-1')
    item('Drive').click()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/drive'))
  })
})

describe('area progress on the bottom nav', () => {
  it('draws one dot on the area that runs work, and opens its view on click', async () => {
    const opened: string[] = []
    const { root, item } = await mountAt('/home', {
      progress: (area) =>
        area === 'files' ? { fraction: 0.4, tone: 'paused', attention: true } : null,
      open: (area) => opened.push(area),
    })

    const dot = item('Drive').querySelector("[data-slot='area-progress-dot']")
    expect(dot?.getAttribute('data-tone')).toBe('paused')
    expect(dot?.getAttribute('data-attention')).toBe('true')
    expect(item('Home').querySelector("[data-slot='area-progress-dot']")).toBeNull()
    expect(root.querySelectorAll("[data-slot='area-progress-dot']")).toHaveLength(1)

    item('Drive').click()
    expect(opened).toEqual(['files'])
    expect(item('Drive').querySelector("[role='status']")?.textContent).toBe(
      'Drive: Needs attention',
    )
  })

  it("opens only the tracker from the active area's item, never the sidebar too", async () => {
    const opened: string[] = []
    const { router, item } = await mountAt('/drive/starred', {
      progress: (area) =>
        area === 'files' ? { fraction: 0.5, tone: 'running', attention: false } : null,
      open: (area) => opened.push(area),
    })

    item('Drive').click()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/drive'))
    expect(opened).toEqual(['files'])
    expect(document.body.querySelector("[role='dialog'] [data-files-panel]")).toBeNull()
    expect(item('Drive').querySelector("[role='status']")?.textContent).toBe('Drive: In progress')
    expect(
      item('Drive')
        .querySelector("[data-slot='area-progress-dot']")
        ?.getAttribute('data-attention'),
    ).toBe('false')
  })

  it('draws no dot once the work is done, and still says so', async () => {
    const { root, item } = await mountAt('/home', {
      progress: (area) =>
        area === 'files' ? { fraction: 1, tone: 'done', attention: false } : null,
      open: () => {},
    })

    expect(root.querySelector("[data-slot='area-progress-dot']")).toBeNull()
    expect(item('Drive').querySelector("[role='status']")?.textContent).toBe('Drive: Done')
  })
})
