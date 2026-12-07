import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'

import StatsForNerdsOverlay from './StatsForNerdsOverlay.vue'

vi.mock('frappe-ui', () => ({ Tooltip: { template: '<slot />' } }))
vi.mock('../composables/useConnectionState', () => ({ useConnectionState: () => ({}) }))
vi.mock('../composables/useE2EEState', () => ({
  useE2EEState: () => ({ isContextReady: { value: false } }),
}))
vi.mock('../composables/useParticipantConnectionState', () => ({
  useParticipantConnectionState: () => ({ lifecycleState: 'healthy', recoveryTimeline: [] }),
}))
vi.mock('../composables/useRTCStats', () => ({
  useRTCStats: () => ({
    snapshot: ref({
      quality: 'good',
      sendTransportState: 'connected',
      receiveTransportState: 'connected',
    }),
    sendStreams: [],
    receiveStreams: [{ id: 'stream-1', source: 'remote audio', participantId: 'guest-123' }],
  }),
}))

describe('Stats for Nerds', () => {
  it('shows the guest name once available alongside the receiving stream participant ID', async () => {
    const participantNames = reactive<Record<string, string>>({})
    const root = document.createElement('div')
    const app = createApp({ render: () => h(StatsForNerdsOverlay, { participantNames }) })
    app.mount(root)

    try {
      root.querySelector<HTMLButtonElement>('[aria-label="Show more"]')?.click()
      await nextTick()
      const stream = root.querySelector('article')
      expect(stream?.textContent).toContain('guest-123')

      participantNames['guest-123'] = 'Morgan Lee'
      await nextTick()
      expect(stream?.textContent).toContain('Morgan Lee')
      expect(stream?.textContent).toContain('guest-123')
    } finally {
      app.unmount()
    }
  })
})
