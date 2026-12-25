import { expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import NetworkIndicator from './NetworkIndicator.vue'

vi.mock('frappe-ui', () => ({
  Tooltip: defineComponent({
    setup(_, { slots }) {
      return () => h('span', slots.default?.())
    },
  }),
}))

it('warns about a poor or critical connection and hides again after recovery', async () => {
  const root = document.createElement('div')
  const quality = ref('unknown')
  const app = createApp({ render: () => h(NetworkIndicator, { quality: quality.value }) })
  app.mount(root)
  try {
    expect(root.querySelector('[data-network-status]')).toBeNull()
    quality.value = 'poor'
    await nextTick()
    expect(root.querySelector('[data-network-status="poor"] svg')).not.toBeNull()
    expect(root.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain(
      'connection is weak',
    )
    quality.value = 'critical'
    await nextTick()
    expect(root.querySelector('[data-network-status="critical"]')).not.toBeNull()
    quality.value = 'good'
    await nextTick()
    expect(root.querySelector('[data-network-status]')).toBeNull()
  } finally {
    app.unmount()
  }
})
