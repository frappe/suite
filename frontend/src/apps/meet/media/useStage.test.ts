// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, defineComponent, effectScope, nextTick, ref, shallowRef } from 'vue'

import { useMeetingStage } from '../composables/useMeetingStage'
import type { MediaSnapshot, MeetingSession } from './sdk'
import { useStage } from './useStage'

function mountDemandStage(
  publications: MediaSnapshot['publications'],
  onStage: (stage: NonNullable<ReturnType<typeof useMeetingStage>>) => void,
) {
  const snapshot = shallowRef<MediaSnapshot>({
    state: 'joined',
    participants: [{ connection: 'remote', subject: 'remote', name: 'Remote' }],
    publications,
    remoteTracks: [],
    localTracks: {},
    visibleCameraLimit: 16,
  })
  const setReceiverDemand = vi.fn().mockResolvedValue({ revision: 1 })
  const client = shallowRef<MeetingSession>({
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
      onStage(useMeetingStage()!)
      return () => null
    },
  })
  const app = createApp({
    components: { Stage },
    setup() {
      useStage(snapshot, ref({ user_id: 'local' }), () => () => {}, client)
    },
    template: '<Stage />',
  })
  app.mount(document.createElement('div'))
  return { snapshot, setReceiverDemand, unmount: () => app.unmount() }
}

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
  const { setReceiverDemand, unmount } = mountDemandStage(
    [{ id: 'camera', source: 'camera', kind: 'video', connection: 'remote' }],
    (stage) => {
      const tile = document.createElement('video')
      Object.defineProperty(tile, 'clientWidth', { value: width })
      stage.video.remote('remote', tile)
      stage.setVisibleParticipants(['remote'])
    },
  )
  try {
    await nextTick()
    expect(setReceiverDemand).toHaveBeenLastCalledWith(1, {
      visible: [{ producerId: 'camera', spatialLayer, temporalLayer: 2 }],
      pins: [],
    })
  } finally {
    unmount()
  }
})

it('adapts a 468 px camera when the gallery crosses nine visible cameras without a resize', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => 'camera-' + i)
  let show!: (ids: string[]) => void
  const { setReceiverDemand, unmount } = mountDemandStage(
    ids.map((connection) => ({ id: connection, connection, source: 'camera', kind: 'video' })),
    (stage) => {
      show = stage.setVisibleParticipants
      const tile = document.createElement('video')
      Object.defineProperty(tile, 'clientWidth', { value: 468 })
      stage.video.remote(ids[0], tile)
    },
  )
  try {
    for (const [count, layer] of [
      [9, 1],
      [10, 0],
      [9, 1],
    ]) {
      show(ids.slice(0, count))
      await nextTick()
      expect(setReceiverDemand.mock.lastCall?.[1].visible[0]).toEqual({
        producerId: ids[0],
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
  const { setReceiverDemand, unmount } = mountDemandStage(
    [{ id: 'camera', source: 'camera', kind: 'video', connection: 'remote' }],
    (stage) => {
      const tile = document.createElement('video')
      Object.defineProperty(tile, 'clientWidth', { value: width })
      stage.video.remote('remote', tile)
      stage.grid.pinTile('participant', 'remote')
    },
  )
  try {
    await nextTick()
    expect(setReceiverDemand).toHaveBeenLastCalledWith(1, {
      visible: [],
      pins: [{ producerId: 'camera', spatialLayer: layer, temporalLayer: 2 }],
    })
  } finally {
    unmount()
  }
})

it('requests full quality for a pinned camera within the automatic camera budget', async () => {
  const { setReceiverDemand, unmount } = mountDemandStage(
    [
      { id: 'camera', source: 'camera', kind: 'video', connection: 'remote' },
      { id: 'screen', source: 'screen', kind: 'video', connection: 'remote' },
    ],
    (stage) => {
      stage.setVisibleParticipants(['remote'])
      stage.grid.pinTile('participant', 'remote')
    },
  )
  try {
    await nextTick()
    expect(setReceiverDemand).toHaveBeenLastCalledWith(1, {
      visible: [],
      pins: [{ producerId: 'camera', spatialLayer: 2, temporalLayer: 2 }],
    })
  } finally {
    unmount()
  }
})

it('offers playback recovery for every blocked microphone without a camera', async () => {
  // SAFETY: The stage uses track identity and hands the track to the mocked attachment function.
  const track = () => new EventTarget() as MediaStreamTrack
  const snapshot = shallowRef<MediaSnapshot>({
    state: 'joined',
    participants: [
      { connection: 'first', subject: 'first' },
      { connection: 'second', subject: 'second' },
    ],
    publications: [
      { id: 'first-mic', source: 'mic', kind: 'audio', connection: 'first' },
      { id: 'second-mic', source: 'mic', kind: 'audio', connection: 'second' },
    ],
    remoteTracks: [
      { id: 'first-mic', track: track() },
      { id: 'second-mic', track: track() },
    ],
    localTracks: {},
    visibleCameraLimit: 16,
  })
  const first = document.createElement('audio')
  const second = document.createElement('audio')
  const firstPlay = vi.spyOn(first, 'play').mockResolvedValue()
  const secondPlay = vi.spyOn(second, 'play').mockResolvedValue()
  const reportPlayback = new Map<HTMLMediaElement, (blocked: boolean) => void>()
  let stage: ReturnType<typeof useStage>
  const app = createApp({
    setup() {
      stage = useStage(
        snapshot,
        ref({ user_id: 'local' }),
        (element, _track, _onError, onBlocked) => {
          if (onBlocked) reportPlayback.set(element, onBlocked)
          return () => {}
        },
        shallowRef(),
      )
      stage.setRemoteAudio('first', first)
      stage.setRemoteAudio('second', second)
      return () => null
    },
  })
  try {
    app.mount(document.createElement('div'))
    await nextTick()
    const current = stage!
    expect(current.remoteAudioIds.value).toEqual(['first', 'second'])
    reportPlayback.get(first)?.(true)
    reportPlayback.get(second)?.(true)
    expect(current.remoteAudioBlocked.value).toBe(true)

    current.resumeRemoteAudio()
    await Promise.resolve()
    expect(firstPlay).toHaveBeenCalledOnce()
    expect(secondPlay).toHaveBeenCalledOnce()
    expect(current.remoteAudioBlocked.value).toBe(false)

    reportPlayback.get(first)?.(true)
    current.setRemoteAudio('first', null)
    await nextTick()
    reportPlayback.get(first)?.(true)
    expect(current.remoteAudioBlocked.value).toBe(false)
  } finally {
    app.unmount()
  }
})

it('keeps the active PiP participant in receiver demand even when hidden from the grid', async () => {
  let setPip!: (id: string | null) => void
  const { setReceiverDemand, unmount } = mountDemandStage(
    [{ id: 'camera', source: 'camera', kind: 'video', connection: 'remote' }],
    (stage) => {
      setPip = stage.setPictureInPictureParticipant!
    },
  )
  try {
    await nextTick()
    setPip('remote')
    await nextTick()
    expect(setReceiverDemand).toHaveBeenLastCalledWith(1, {
      visible: [],
      pins: [{ producerId: 'camera', spatialLayer: 2, temporalLayer: 2 }],
    })
    setPip(null)
    await nextTick()
    expect(setReceiverDemand).toHaveBeenLastCalledWith(2, { visible: [], pins: [] })
  } finally {
    unmount()
  }
})

it('derives localNetworkQuality from Flock send health, multi-remote stalls, and session recovery', () => {
  let quality: ReturnType<typeof ref<string>> | undefined
  const { snapshot, unmount } = mountDemandStage(
    [{ id: 'local-mic', source: 'mic', kind: 'audio', connection: 'local' }],
    (stage) => {
      quality = stage.localNetworkQuality
    },
  )
  const cases: [Partial<MediaSnapshot>, string][] = [
    [{ state: 'closed', recovery: 'recovering' }, 'good'],
    [{ state: 'joined', recovery: 'media_pending', mediaHealth: [] }, 'good'],
    [{ recovery: 'authority_required' }, 'good'],
    [
      { recovery: undefined, mediaHealth: [{ id: 'local-mic', state: 'degraded', attempts: 0 }] },
      'good',
    ],
    [{ mediaHealth: [{ id: 'remote-1', state: 'exhausted', attempts: 3 }] }, 'good'],
    [{ mediaHealth: [{ id: 'local-mic', state: 'recovering', attempts: 1 }] }, 'poor'],
    [{ mediaHealth: [{ id: 'local-mic', state: 'exhausted', attempts: 4 }] }, 'critical'],
    [
      {
        mediaHealth: [
          { id: 'remote-1', state: 'recovering', attempts: 1 },
          { id: 'remote-2', state: 'recovering', attempts: 1 },
        ],
      },
      'poor',
    ],
    [
      {
        mediaHealth: [
          { id: 'remote-1', state: 'exhausted', attempts: 3 },
          { id: 'remote-2', state: 'exhausted', attempts: 3 },
        ],
      },
      'critical',
    ],
    [
      { mediaHealth: [{ id: 'local-mic', state: 'healthy', attempts: 0 }], recovery: 'recovering' },
      'critical',
    ],
    [{ recovery: undefined }, 'good'],
  ]
  try {
    expect(quality?.value).toBe('good')
    for (const [patch, expected] of cases) {
      snapshot.value = { ...snapshot.value, ...patch }
      expect(quality?.value).toBe(expected)
    }
  } finally {
    unmount()
  }
})

it('shows the people you expect until the call lists them, in the same tiles', () => {
  const snapshot = shallowRef<MediaSnapshot>()
  const expected = ref([
    { user_id: 'leo@example.com', subject: 'b', full_name: 'Leo' },
    { user_id: 'asha@example.com', subject: 'a', full_name: 'Asha' },
  ])
  const scope = effectScope()
  const { participants } = scope.run(() =>
    useStage(
      snapshot,
      ref({ user_id: 'local' }),
      () => () => {},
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
  snapshot.value = {
    state: 'joined',
    participants: [
      { connection: 'x1', subject: 'b', name: 'Leo' },
      { connection: 'x2', subject: 'me', local: true },
      { connection: 'x3', subject: 'a', name: 'Asha' },
    ],
    publications: [],
    remoteTracks: [],
    localTracks: {},
    visibleCameraLimit: 16,
  }
  expect(tiles()).toEqual(people)
  expect(Object.keys(participants.value).sort()).toEqual(['x1', 'x3'])
  scope.stop()
})

it('keeps the last picture on a tile while it leaves, so it never fades out black', async () => {
  // SAFETY: The stage uses track identity and hands the track to the mocked attachment function.
  const track = new EventTarget() as MediaStreamTrack
  const detach = vi.fn()
  const snapshot = shallowRef<MediaSnapshot>({
    state: 'joined',
    participants: [{ connection: 'remote', subject: 'remote', name: 'Remote' }],
    publications: [{ id: 'camera', source: 'camera', kind: 'video', connection: 'remote' }],
    remoteTracks: [{ id: 'camera', track }],
    localTracks: {},
    visibleCameraLimit: 16,
  })
  let stage: ReturnType<typeof useMeetingStage>
  const Stage = defineComponent({
    setup() {
      stage = useMeetingStage()
      return () => null
    },
  })
  const app = createApp({
    components: { Stage },
    setup() {
      useStage(snapshot, ref({ user_id: 'local' }), () => detach, shallowRef())
    },
    template: '<Stage />',
  })
  app.mount(document.createElement('div'))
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
    app.unmount()
  }
})
