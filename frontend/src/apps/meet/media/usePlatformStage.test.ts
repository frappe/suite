// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, ref, shallowRef } from 'vue'

import { useMeetingStage } from '../composables/useMeetingStage'
import type { MediaSnapshot, PlatformSession } from './platformSdk'
import { usePlatformStage } from './usePlatformStage'

it('requests full quality for a pinned camera within the automatic camera budget', async () => {
  const snapshot = shallowRef<MediaSnapshot>({
    state: 'joined',
    participants: [{ connection: 'remote', subject: 'remote', name: 'Remote' }],
    publications: [
      { id: 'camera', source: 'camera', kind: 'video', connection: 'remote' },
      { id: 'screen', source: 'screen', kind: 'video', connection: 'remote' },
    ],
    remoteTracks: [],
    localTracks: {},
    visibleCameraLimit: 16,
  })
  const setReceiverDemand = vi.fn().mockResolvedValue({ revision: 1 })
  const client = shallowRef<PlatformSession>({
    getSnapshot: () => snapshot.value,
    subscribe: () => () => {},
    join: vi.fn(),
    leave: vi.fn(),
    setSource: vi.fn(),
    selectDevice: vi.fn(),
    selectSpeaker: vi.fn(),
    speakerSupported: false,
    setReceiverDemand,
  })
  const Stage = defineComponent({
    setup() {
      const stage = useMeetingStage()!
      stage.setVisibleParticipants(['remote'])
      stage.grid.pinTile('participant', 'remote')
      return () => null
    },
  })
  const app = createApp({
    components: { Stage },
    template: '<Stage />',
    setup() {
      usePlatformStage(snapshot, ref({ user_id: 'local' }), () => () => {}, client)
    },
  })
  try {
    app.mount(document.createElement('div'))
    await nextTick()
    expect(setReceiverDemand).toHaveBeenLastCalledWith(1, {
      visible: [],
      pins: [{ producerId: 'camera', spatialLayer: 2, temporalLayer: 2 }],
    })
  } finally {
    app.unmount()
  }
})
