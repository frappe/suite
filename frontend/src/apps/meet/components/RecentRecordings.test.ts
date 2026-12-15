import { expect, it, vi } from 'vitest'
import { createApp } from 'vue'

import RecentRecordings from './RecentRecordings.vue'

vi.mock('@/api', () => ({
  api: { meet: { recordings: { list: 'recordings' } }, drive: { nodes: { get: 'node' } } },
  useQuery(operation: string, input: () => { node: string; expand?: string }) {
    if (operation === 'recordings')
      return { data: [{ name: 'capture', artifact: 'video', room_title: 'Review' }] }
    const { node, expand } = input()
    if (node !== 'video') return {}
    return {
      data: {
        parent_node: 'review-folder',
        breadcrumbs:
          expand === 'breadcrumbs'
            ? [
                { name: 'home', title: 'My files' },
                { name: 'meet-folder', title: 'Meet' },
                { name: 'review-folder', title: 'Review - 2026-12-15 10-00' },
              ]
            : undefined,
      },
    }
  },
}))

it('opens the Meet folder from View all and the video from its recording row', () => {
  const root = document.createElement('div')
  const app = createApp(RecentRecordings)
  app.mount(root)
  try {
    expect(root.querySelector('[label="View all"]')?.getAttribute('route')).toBe(
      '/drive/f/meet-folder',
    )
    expect(root.querySelector('.recording-row')?.getAttribute('route')).toBe('/d/video')
  } finally {
    app.unmount()
  }
})
