import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'

import StatsForNerdsOverlay from './StatsForNerdsOverlay.vue'

vi.mock('frappe-ui', () => ({ Tooltip: { template: '<div><slot /></div>' } }))

describe('Stats for Nerds', () => {
  it('names the streams and shows the route, bitrate and recovery history', async () => {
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
      encryptionActive: ref(false),
      lifecycleState: ref('degraded'),
      recoveryTimeline: ref([
        { at: '2026-01-01T00:00:00.000Z', state: 'reconnecting' as const, detail: 'ice_restart' },
      ]),
    }
    const participantNames = reactive<Record<string, string>>({})
    const root = document.createElement('div')
    const app = createApp({
      render: () =>
        h(StatsForNerdsOverlay, {
          participantNames,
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
      expect(root.querySelector('article')?.textContent).toContain('conn-peer')
      participantNames['conn-peer'] = 'Alex Rivera'
      await nextTick()
      expect(root.querySelector('article')?.textContent).toContain('Alex Rivera')
      expect(root.textContent).toContain('ice_restart')
    } finally {
      app.unmount()
    }
  })
})
