// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, ref } from 'vue'

import MeetingMedia from './MeetingMedia.vue'

const route = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { meetingId: 'meeting-room' } }) }))
vi.mock('@/platform/session', () => ({ useSession: () => ({ status: ref('authenticated') }) }))
vi.mock('../media/route', () => ({ loadMeetingMediaRoute: route }))
vi.mock('./Meeting.vue', async () => {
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

it.each([
  [{ call: 'call-1' }, 'Join page call-1'],
  [{ unavailable: 'unconnected' }, 'Calls are not set up on this site'],
  [{ unavailable: 'denied' }, 'You can’t join this meeting'],
  [undefined, 'Could not load the meeting'],
])('shows the join page at once, then says why there is no call (%#)', async (result, shown) => {
  if (result) route.mockResolvedValue(result)
  else route.mockRejectedValue(new Error('offline'))
  const root = document.createElement('div')
  const app = createApp(MeetingMedia)
  app.mount(root)
  expect(root.textContent).toBe('Join page ')
  await vi.waitFor(() => expect(root.textContent).toContain(shown))
  app.unmount()
})
