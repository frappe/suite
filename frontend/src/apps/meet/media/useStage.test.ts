// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it, vi } from 'vitest'
import { createApp, defineComponent, effectScope, nextTick, ref, shallowRef } from 'vue'

import { useMeetingStage } from '../composables/useMeetingStage'
import { callSnapshot, person, publicationsOf } from './callFixtures'
import type { Call, CallSnapshot, MediaHealth } from './sdk'
import { useStage } from './useStage'

function fakeCall(snapshot: () => CallSnapshot, health: () => MediaHealth[] = () => []) {
  const setLayerDemand = vi.fn<Call['advanced']['setLayerDemand']>().mockResolvedValue()
  const detach = vi.fn()
  const call = fromPartial<Call>({
    video: { attach: () => detach },
    diagnostics: { health },
    advanced: { publications: () => publicationsOf(snapshot()), setLayerDemand },
  })
  return { call, setLayerDemand, detach }
}

function mountStage(
  participants: CallSnapshot['participants'],
  onStage: (stage: NonNullable<ReturnType<typeof useMeetingStage>>) => void,
  health?: () => MediaHealth[],
) {
  const snapshot = shallowRef(callSnapshot({ participants }))
  const { call, setLayerDemand, detach } = fakeCall(() => snapshot.value, health)
  const Stage = defineComponent({
    setup() {
      onStage(useMeetingStage()!)
      return () => null
    },
  })
  const app = createApp({
    components: { Stage },
    setup() {
      useStage(snapshot, ref({ user_id: 'local' }), shallowRef(call))
    },
    template: '<Stage />',
  })
  app.mount(document.createElement('div'))
  return { snapshot, setLayerDemand, detach, unmount: () => app.unmount() }
}

const onCamera = (id: string) => person(id, { camera: { enabled: true } })

it.each([
  [319, 0],
  [320, 1],
  [370, 1],
  [479, 1],
  [480, 1],
  [639, 1],
  [640, 2],
  [720, 2],
  [960, 2],
])('selects the gallery layer for a %i px tile', async (width, spatialLayer) => {
  const { setLayerDemand, unmount } = mountStage([onCamera('remote')], (stage) => {
    const tile = document.createElement('video')
    Object.defineProperty(tile, 'clientWidth', { value: width })
    stage.video.remote('remote', tile)
    stage.setVisibleParticipants(['remote'])
  })
  try {
    await nextTick()
    expect(setLayerDemand).toHaveBeenLastCalledWith({
      visible: [{ publicationId: 'remote-camera', spatialLayer, temporalLayer: 2 }],
      pinned: [],
    })
  } finally {
    unmount()
  }
})

it('adapts a 468 px camera when the gallery crosses nine visible cameras without a resize', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => 'camera-' + i)
  let show!: (ids: string[]) => void
  const { setLayerDemand, unmount } = mountStage(ids.map(onCamera), (stage) => {
    show = stage.setVisibleParticipants
    const tile = document.createElement('video')
    Object.defineProperty(tile, 'clientWidth', { value: 468 })
    stage.video.remote(ids[0], tile)
  })
  try {
    for (const [count, layer] of [
      [9, 1],
      [10, 0],
      [9, 1],
    ]) {
      show(ids.slice(0, count))
      await nextTick()
      expect(setLayerDemand.mock.lastCall?.[0]?.visible[0]).toEqual({
        publicationId: `${ids[0]}-camera`,
        spatialLayer: layer,
        temporalLayer: 2,
      })
    }
  } finally {
    unmount()
  }
})

it.each([
  [180, 1],
  [560, 1],
  [748, 2],
])('requests the layer a %i px pinned tile needs, never a thumbnail', async (width, layer) => {
  const { setLayerDemand, unmount } = mountStage([onCamera('remote')], (stage) => {
    const tile = document.createElement('video')
    Object.defineProperty(tile, 'clientWidth', { value: width })
    stage.video.remote('remote', tile)
    stage.grid.pinTile('participant', 'remote')
  })
  try {
    await nextTick()
    expect(setLayerDemand).toHaveBeenLastCalledWith({
      visible: [],
      pinned: [{ publicationId: 'remote-camera', spatialLayer: layer, temporalLayer: 2 }],
    })
  } finally {
    unmount()
  }
})

it('requests full quality for a pinned camera within the automatic camera budget', async () => {
  const { setLayerDemand, unmount } = mountStage(
    [person('remote', { camera: { enabled: true }, screen: { enabled: true } })],
    (stage) => {
      stage.setVisibleParticipants(['remote'])
      stage.grid.pinTile('participant', 'remote')
    },
  )
  try {
    await nextTick()
    expect(setLayerDemand).toHaveBeenLastCalledWith({
      visible: [],
      pinned: [{ publicationId: 'remote-camera', spatialLayer: 2, temporalLayer: 2 }],
    })
  } finally {
    unmount()
  }
})

it('keeps the active PiP participant in receiver demand even when hidden from the grid', async () => {
  let setPip!: (id: string | null) => void
  const { setLayerDemand, unmount } = mountStage([onCamera('remote')], (stage) => {
    setPip = stage.setPictureInPictureParticipant!
  })
  try {
    await nextTick()
    setPip('remote')
    await nextTick()
    expect(setLayerDemand).toHaveBeenLastCalledWith({
      visible: [],
      pinned: [{ publicationId: 'remote-camera', spatialLayer: 2, temporalLayer: 2 }],
    })
    setPip(null)
    await nextTick()
    expect(setLayerDemand).toHaveBeenLastCalledWith({ visible: [], pinned: [] })
  } finally {
    unmount()
  }
})

it('derives localNetworkQuality from Flock send health, multi-remote stalls, and reconnects', () => {
  let quality: ReturnType<typeof ref<string>> | undefined
  let health: MediaHealth[] = []
  const { snapshot, unmount } = mountStage(
    [],
    (stage) => {
      quality = stage.localNetworkQuality
    },
    () => health,
  )
  const path = (participantId: string, state: MediaHealth['state']): MediaHealth => ({
    participantId,
    source: 'mic',
    state,
    attempts: 1,
  })
  const cases: [CallSnapshot['status'], MediaHealth[], string][] = [
    ['joined', [path('local', 'degraded')], 'good'],
    ['joined', [path('remote-1', 'exhausted')], 'good'],
    ['joined', [path('local', 'recovering')], 'poor'],
    ['joined', [path('local', 'exhausted')], 'critical'],
    ['joined', [path('remote-1', 'recovering'), path('remote-2', 'recovering')], 'poor'],
    ['joined', [path('remote-1', 'exhausted'), path('remote-2', 'exhausted')], 'critical'],
    ['reconnecting', [path('local', 'healthy')], 'critical'],
    ['joined', [path('local', 'healthy')], 'good'],
    ['ended', [path('local', 'exhausted')], 'good'],
  ]
  try {
    expect(quality?.value).toBe('good')
    for (const [status, state, expected] of cases) {
      health = state
      snapshot.value = { ...snapshot.value, status }
      expect(quality?.value).toBe(expected)
    }
  } finally {
    unmount()
  }
})

it('shows the people you expect until the call lists them, in the same tiles', () => {
  const snapshot = shallowRef<CallSnapshot>()
  const expected = ref([
    { user_id: 'leo@example.com', subject: 'b', full_name: 'Leo' },
    { user_id: 'asha@example.com', subject: 'a', full_name: 'Asha' },
  ])
  const scope = effectScope()
  const { participants } = scope.run(() =>
    useStage(
      snapshot,
      ref({ user_id: 'local' }),
      shallowRef(),
      undefined,
      undefined,
      undefined,
      ref({ a: '/asha.png' }),
      expected,
    ),
  )!
  const tiles = () =>
    Object.values(participants.value).map((person) => [
      person.tile_key,
      person.user_name,
      person.avatar,
    ])
  const people = [
    ['a', 'Asha', '/asha.png'],
    ['b', 'Leo', null],
  ]
  expect(tiles()).toEqual(people)
  snapshot.value = callSnapshot({
    participants: [
      person('x1', { userId: 'b', name: 'Leo' }),
      person('x2', { userId: 'me', isLocal: true }),
      person('x3', { userId: 'a', name: 'Asha' }),
    ],
  })
  expect(tiles()).toEqual(people)
  expect(Object.keys(participants.value).sort()).toEqual(['x1', 'x3'])
  scope.stop()
})

it('keeps the last picture on a tile while it leaves, so it never fades out black', async () => {
  let stage: Parameters<Parameters<typeof mountStage>[1]>[0]
  const { detach, unmount } = mountStage([onCamera('remote')], (mounted) => {
    stage = mounted
  })
  const tile = document.createElement('div')
  const video = document.createElement('video')
  Object.defineProperty(video, 'videoWidth', { value: 640 })
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  tile.append(video)
  document.body.append(tile)
  try {
    stage!.video.remote('remote', video)
    await nextTick()
    expect(tile.querySelector('canvas')).toBeNull()
    stage!.video.remote('remote', null)
    await nextTick()
    expect(detach).toHaveBeenCalledOnce()
    expect(tile.querySelector('canvas')).not.toBeNull()
  } finally {
    context.mockRestore()
    tile.remove()
    unmount()
  }
})
