import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import CalendarTabBar from '@/apps/calendar/components/mobile/CalendarTabBar.vue'
import { reportPhoneEventForm } from '@/apps/calendar/composables/phoneEventForm'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const calls = vi.hoisted(() => ({ sheets: fromPartial<string[]>([]) }))
vi.hoisted(() => Object.defineProperty(window, 'innerWidth', { value: 375 }))

vi.mock('frappe-ui', async (original) => {
  const { defineComponent, h } = await import('vue')
  return {
    ...(await original<object>()),
    Avatar: defineComponent({ setup: () => () => h('span') }),
    BottomSheet: defineComponent({
      props: { open: Boolean },
      setup:
        (props, { slots }) =>
        () =>
          props.open ? h('div', slots.default?.()) : null,
    }),
    usePortalTarget: () => undefined,
  }
})
vi.mock('@/apps/calendar/stores/user', () => ({ userStore: () => ({ accountId: 'a' }) }))
vi.mock('@/platform/area-sidebar', () => ({
  openAreaSidebar: (area: string) => calls.sheets.push(area),
}))
vi.mock('@/platform/session', async (original) => {
  const { ref } = await import('vue')
  const session = {
    status: ref('authenticated'),
    user: ref({ id: 'a@suite.test', fullName: 'Ada', avatar: null }),
    onLogout: () => () => {},
  }
  return { ...(await original<object>()), useSession: () => session }
})

const translate = (text: string) => text
vi.stubGlobal('__', translate)

let cleanup: (() => void) | undefined
beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup?.()
  calls.sheets = []
})

async function mountAt(path: string) {
  const page = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['day', 'week', 'month', 'agenda', 'search', 'profile'].map((view) => ({
      path: `/calendar/account/:accountId/${view}`,
      name: `calendar-${view}`,
      component: page,
    })),
  })
  await router.push(path)
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ setup: () => () => h(CalendarTabBar) })
  app.config.globalProperties.__ = translate
  app.use(router)
  app.mount(root)
  await router.isReady()
  await nextTick()
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const nav = () => document.querySelector<HTMLElement>('nav[aria-label="Calendar"]')
  const tabs = () => [...(nav()?.querySelectorAll<HTMLElement>('button') ?? [])]
  const items = () => tabs().map((tab) => tab.textContent?.trim())
  const item = (label: string) => tabs().find((tab) => tab.textContent?.trim() === label)!
  const newEvent = () => document.querySelector<HTMLElement>('button[aria-label="Create"]')
  const choice = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('button')].find(
      (option) => option.textContent?.trim() === label,
    )
  return { router, nav, items, item, newEvent, choice }
}

describe("Calendar's bottom bar", () => {
  it('holds the view you are on, Search and your profile, and no other app', async () => {
    const { items } = await mountAt('/calendar/account/a/week')
    expect(items()).toEqual(['Week', 'Search', 'Settings'])
  })

  it('opens the views and calendars from the view you are on', async () => {
    const { item, router } = await mountAt('/calendar/account/a/month')
    item('Month').click()
    expect(calls.sheets).toEqual(['calendar'])
    expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/month')
  })

  it('opens Search and Profile', async () => {
    const { item, router } = await mountAt('/calendar/account/a/agenda')
    item('Search').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/search'),
    )
    item('Settings').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/profile'),
    )
  })

  it('goes back to the view the calendar was left in, from Profile', async () => {
    localStorage.setItem('calendar-view', 'calendar-day')
    const { items, item, router } = await mountAt('/calendar/account/a/profile')
    expect(items()[0]).toBe('Day')
    item('Day').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/day'),
    )
    expect(calls.sheets).toEqual([])
  })

  it('goes back to the agenda from Search when no view is remembered', async () => {
    const { items, item, router } = await mountAt('/calendar/account/a/search')
    expect(items()[0]).toBe('Agenda')
    item('Agenda').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/agenda'),
    )
  })

  it('starts an event or time off from the round button, which stays off Search and an open event', async () => {
    const { newEvent, choice, router } = await mountAt('/calendar/account/a/search')
    expect(newEvent()).toBeNull()
    await router.push('/calendar/account/a/week?event=e1')
    await nextTick()
    expect(newEvent()).toBeNull()

    await router.push('/calendar/account/a/week')
    await nextTick()
    newEvent()!.click()
    await vi.waitFor(() => expect(choice('Event')).toBeTruthy())
    choice('Event')!.click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/week?new=1'),
    )

    await router.push('/calendar/account/a/week')
    await nextTick()
    newEvent()!.click()
    await vi.waitFor(() => expect(choice('Time off')).toBeTruthy())
    choice('Time off')!.click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/calendar/account/a/week?new=time-off'),
    )
  })

  it('steps aside while the event form is up, though the URL no longer says so', async () => {
    const { nav } = await mountAt('/calendar/account/a/week')
    const form = effectScope()
    form.run(() => reportPhoneEventForm(ref(true)))
    await nextTick()
    expect(nav()).toBeNull()
    form.stop()
    await nextTick()
    expect(nav()).not.toBeNull()
  })
})
