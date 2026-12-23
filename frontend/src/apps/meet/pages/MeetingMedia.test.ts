// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, ref } from 'vue'

import MeetingMedia from './MeetingMedia.vue'

const route = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { meetingId: 'meeting-room' } }) }))
vi.mock('@/platform/session', () => ({ useSession: () => ({ status: ref('authenticated') }) }))
vi.mock('../media/route', () => ({ loadMeetingMediaRoute: route }))
vi.mock('./PlatformMeeting.vue', () => ({
  __esModule: true,
  default: { template: '<div>Call preview</div>' },
}))

it.each([
  [{ call: 'call' }, 'Call preview'],
  [{ unavailable: 'unconnected' }, 'Calls are not set up on this site'],
  [{ unavailable: 'denied' }, 'You can’t join this meeting'],
  [undefined, 'Could not load the meeting'],
])('opens the call, or says why there is none (%#)', async (result, shown) => {
  if (result) route.mockResolvedValue(result)
  else route.mockRejectedValue(new Error('offline'))
  const root = document.createElement('div')
  const app = createApp(MeetingMedia)
  app.mount(root)
  await vi.waitFor(() => expect(root.textContent).toContain(shown))
  app.unmount()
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
