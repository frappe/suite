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

  it('renders custom platform stats source without legacy SFU composables', async () => {
    const source = {
      snapshot: ref({
        timestamp: 1000,
        quality: 'poor' as const,
        downloadBitrate: 256_000,
        protocol: 'tcp',
        localCandidateType: 'relay',
        signalingConnected: true,
        sendTransportState: 'connected',
        receiveTransportState: 'connected',
        streams: [
          {
            id: 'cons-1',
            direction: 'receive' as const,
            kind: 'video' as const,
            source: 'remote video' as const,
            participantId: 'conn-peer',
            bitrate: 256_000,
            paused: false,
            muted: false,
          },
        ],
      }),
      error: ref<string | null>(null),
      lifecycleState: ref('degraded'),
      recoveryTimeline: ref([
        { at: '2026-01-01T00:00:00.000Z', state: 'reconnecting' as const, detail: 'ice_restart' },
      ]),
    }
    const root = document.createElement('div')
    const app = createApp({
      render: () =>
        h(StatsForNerdsOverlay, {
          participantNames: { 'conn-peer': 'Alex Rivera' },
          source,
        }),
    })
    app.mount(root)

    try {
      expect(root.textContent).toContain('poor')
      expect(root.textContent).toContain('256 kbps')
      expect(root.textContent).toContain('degraded')
      root.querySelector<HTMLButtonElement>('[aria-label="Show more"]')?.click()
      await nextTick()
      expect(root.textContent).toContain('relay → unknown')
      expect(root.textContent).toContain('TCP')
      expect(root.textContent).toContain('Alex Rivera')
      expect(root.textContent).toContain('ice_restart')
    } finally {
      app.unmount()
    }
  })
})
