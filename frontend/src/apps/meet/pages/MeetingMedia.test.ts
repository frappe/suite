// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'

import MeetingMedia from './MeetingMedia.vue'

const route = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { meetingId: 'meeting-room' } }) }))
vi.mock('../media/route', () => ({ loadMeetingMediaRoute: route }))
vi.mock('./Meeting.vue', () => ({ default: { template: '<div>Stock meeting preview</div>' } }))
vi.mock('./PlatformMeeting.vue', async () => {
  const { h, ref } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['route'],
      setup(props: { route: Promise<{ call: string }> }) {
        const call = ref('')
        void props.route.then((loaded) => (call.value = loaded.call))
        return () => h('div', `Join page ${call.value}`)
      },
    },
  }
})

afterEach(() => {
  window.meet_media_routing = undefined
})

it('mounts the stock meeting without checking media routing on an unconfigured site', () => {
  const root = document.createElement('div')
  const app = createApp(MeetingMedia)
  app.mount(root)
  expect(root.textContent).toContain('Stock meeting preview')
  expect(route).not.toHaveBeenCalled()
  app.unmount()
})

it.each([
  [{ backend: 'alternate', call: 'call-1' }, 'Join page call-1'],
  [{ backend: 'meet' }, 'Stock meeting preview'],
  [undefined, 'Could not load the meeting'],
])('shows the join page at once, then what the route says (%#)', async (result, shown) => {
  window.meet_media_routing = true
  if (result) route.mockResolvedValue(result)
  else route.mockRejectedValue(new Error('offline'))
  const root = document.createElement('div')
  const app = createApp(MeetingMedia)
  app.mount(root)
  expect(root.textContent).toBe('Join page ')
  await vi.waitFor(() => expect(root.textContent).toContain(shown))
  app.unmount()
})
