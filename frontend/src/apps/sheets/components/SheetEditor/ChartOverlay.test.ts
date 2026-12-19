import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'

import ChartOverlay from './ChartOverlay.vue'

vi.mock('frappe-ui', () => ({
  Button: defineComponent({
    props: { icon: String, tooltip: String, theme: String, variant: String },
    setup:
      (props, { attrs }) =>
      () =>
        h('button', {
          ...attrs,
          'data-frappe-button': '',
          'data-icon': props.icon,
          'data-tooltip': props.tooltip,
          'data-theme': props.theme,
        }),
  }),
}))
vi.mock('./ChartView.vue', () => ({ default: { render: () => null } }))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

function mountOverlay() {
  const events: Array<[string, unknown]> = []
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () =>
      h(ChartOverlay, {
        charts: [{ id: 'c1', position: { sheet: 'Sheet1', x: 0, y: 0, width: 400, height: 300 } }],
        currentSheet: 'Sheet1',
        getSource: () => ({ matrix: [], numFmts: null }),
        selectedId: 'c1',
        onEdit: (id: string) => events.push(['edit', id]),
        onRefresh: (id: string) => events.push(['refresh', id]),
        onDelete: (id: string) => events.push(['delete', id]),
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  return { root, events }
}

describe('ChartOverlay actions', () => {
  it('are frappe-ui Buttons with lucide icons and tooltips that act on the chart', async () => {
    const { root, events } = mountOverlay()
    await nextTick()
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.co-actions button')]
    expect(
      buttons.map((b) => [
        b.hasAttribute('data-frappe-button'),
        b.dataset.icon,
        b.dataset.tooltip,
        b.getAttribute('aria-label'),
      ]),
    ).toEqual([
      [true, 'lucide-pencil', 'Edit chart', 'Edit chart'],
      [true, 'lucide-refresh-cw', 'Refresh data', 'Refresh data'],
      [true, 'lucide-trash-2', 'Delete chart', 'Delete chart'],
    ])
    expect(buttons[2]?.dataset.theme).toBe('red')
    for (const b of buttons) b.click()
    expect(events).toEqual([
      ['edit', 'c1'],
      ['refresh', 'c1'],
      ['delete', 'c1'],
    ])
  })
})
