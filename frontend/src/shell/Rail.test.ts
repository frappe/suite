import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import type { AreaDefinition } from '@/platform/contracts'
import Rail from '@/shell/Rail.vue'

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passThrough = defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return { SidebarRail: passThrough, ScrollArea: passThrough }
})
vi.mock('@/shell/RailItem.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: { label: String, active: Boolean },
      setup: (props) => () =>
        h('a', { 'data-rail-item': props.label, 'data-active': String(props.active) }),
    }),
  }
})
vi.mock('@/shell/AccountMenu.vue', () => ({ default: { render: () => null } }))
vi.mock('@/shell/WorkspaceMenu.vue', () => ({ default: { render: () => null } }))
vi.mock('@/shell/areaProgress', () => ({ useAreaProgress: () => null }))
vi.mock('@/platform/workspace', async () => {
  const { ref } = await import('vue')
  return { useWorkspace: () => ({ workspaceName: ref('Northwind'), workspaceLogo: ref('') }) }
})
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
)

const icon = defineComponent({ setup: () => () => h('span') })
const area = (id: string, label: string) => ({
  id,
  label: () => label,
  icon,
  to: `/${id}`,
  skeleton: { pane: 'list' as const },
  loadRoutes: vi.fn(),
})
const areas: AreaDefinition[] = [
  area('home', 'Home'),
  area('mail', 'Mail'),
  { ...area('people', 'Contacts'), placement: 'nested', parent: 'mail' },
]

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

function mountAt(activeArea: string) {
  const root = document.createElement('div')
  const app = createApp({ setup: () => () => h(Rail, { areas, activeArea, badges: {} }) })
  app.config.globalProperties.__ = (text: string) => text
  app.use(createPinia())
  app.mount(root)
  cleanup = () => app.unmount()
  const items = [...root.querySelectorAll<HTMLElement>('[data-rail-item]')]
  return {
    labels: items.map((item) => item.dataset.railItem),
    active: items.flatMap((item) =>
      item.dataset.active === 'true' ? [item.dataset.railItem] : [],
    ),
  }
}

describe('the rail inside Contacts', () => {
  it('keeps Mail lit and draws no item of its own for Contacts', () => {
    const rail = mountAt('people')

    expect(rail.labels).not.toContain('Contacts')
    expect(rail.active).toEqual(['Mail'])
  })

  it('lights the open area itself everywhere else', () => {
    expect(mountAt('home').active).toEqual(['Home'])
  })
})
