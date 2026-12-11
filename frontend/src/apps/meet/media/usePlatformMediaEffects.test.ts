import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'

import {
  setAutoFramingEnabled,
  setBackgroundBlurEnabled,
  setBackgroundImageEnabled,
  setBlurIntensity,
  setSelectedBackgroundImage,
} from '../data/backgroundEffects'
import { setNoiseCancellationEnabled } from '../data/mediaPreferences'
import type { LocalInput, MediaProcessor, MediaSnapshot, PlatformSession } from './platformSdk'
import { usePlatformMediaEffects } from './usePlatformMediaEffects'

interface ErrorRef {
  value: string | null
}
const mocks = vi.hoisted(() => {
  const backgroundError: ErrorRef = { value: null }
  const noiseError: ErrorRef = { value: null }
  return {
    applyBackgroundEffects: vi.fn(),
    disposeBackgroundEffects: vi.fn().mockResolvedValue(undefined),
    backgroundError,
    applyNoiseCancellation: vi.fn(),
    stopNoiseCancellation: vi.fn(),
    noiseError,
    toastWarning: vi.fn(),
  }
})

vi.mock('frappe-ui', () => ({ toast: { warning: mocks.toastWarning } }))
vi.mock('../composables/useBackgroundEffects', () => ({
  useBackgroundEffects: () => ({
    error: mocks.backgroundError,
    applyBackgroundEffects: mocks.applyBackgroundEffects,
    dispose: mocks.disposeBackgroundEffects,
  }),
}))
vi.mock('../composables/useNoiseCancellation', () => ({
  useNoiseCancellation: () => ({
    error: mocks.noiseError,
    applyNoiseCancellation: mocks.applyNoiseCancellation,
    stopProcessing: mocks.stopNoiseCancellation,
  }),
}))

class FakeMediaStream {
  constructor(private tracks: MediaStreamTrack[] = []) {}
  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === 'video')
  }
  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === 'audio')
  }
}

const makeTrack = (id: string, kind: 'video' | 'audio') =>
  fromPartial<MediaStreamTrack>({ id, kind, readyState: 'live', stop: vi.fn() })

const emptySnapshot = (patch: Partial<MediaSnapshot> = {}): MediaSnapshot => ({
  state: 'joined',
  participants: [],
  publications: [],
  remoteTracks: [],
  localTracks: {},
  visibleCameraLimit: 16,
  ...patch,
})

function mount() {
  const setProcessor = vi
    .fn<(source: LocalInput, processor: MediaProcessor | undefined) => Promise<void>>()
    .mockResolvedValue(undefined)
  const client = shallowRef<PlatformSession | undefined>(
    fromPartial<PlatformSession>({ setProcessor }),
  )
  const snapshot = shallowRef<MediaSnapshot | undefined>(emptySnapshot())
  const scope = effectScope()
  scope.run(() => usePlatformMediaEffects(client, snapshot))
  return { setProcessor, client, snapshot, stop: () => scope.stop() }
}

beforeEach(() => {
  vi.stubGlobal('MediaStream', FakeMediaStream)
  setBackgroundBlurEnabled(false)
  setBackgroundImageEnabled(false)
  setSelectedBackgroundImage('')
  setBlurIntensity(4)
  setAutoFramingEnabled(false)
  setNoiseCancellationEnabled(false)
  mocks.backgroundError.value = null
  mocks.noiseError.value = null
  mocks.applyBackgroundEffects.mockReset()
  mocks.disposeBackgroundEffects.mockClear()
  mocks.applyNoiseCancellation.mockReset()
  mocks.stopNoiseCancellation.mockClear()
  mocks.toastWarning.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('usePlatformMediaEffects', () => {
  it('registers, updates, and clears the camera background processor on Flock', async () => {
    const { setProcessor, stop } = mount()
    const processedTrack = makeTrack('processed-video', 'video')
    const cleanup = vi.fn()
    const updateOptions = vi.fn().mockResolvedValue(undefined)
    mocks.applyBackgroundEffects.mockResolvedValue({
      stream: new FakeMediaStream([processedTrack]),
      cleanup,
      updateOptions,
    })

    try {
      expect(setProcessor).not.toHaveBeenCalled()
      setBackgroundBlurEnabled(true)
      await nextTick()
      expect(setProcessor).toHaveBeenCalledTimes(1)
      expect(setProcessor).toHaveBeenLastCalledWith('camera', expect.any(Function))

      const processor = setProcessor.mock.calls[0]?.[1]
      const output = await processor!(makeTrack('raw-video', 'video'), { onError: vi.fn() })
      expect(output.track).toBe(processedTrack)
      expect(mocks.applyBackgroundEffects).toHaveBeenCalledWith(
        expect.any(FakeMediaStream),
        expect.objectContaining({ backgroundBlurEnabled: true, blurIntensity: 4 }),
      )

      setBlurIntensity(20)
      await nextTick()
      expect(setProcessor).toHaveBeenCalledTimes(1)
      expect(updateOptions).toHaveBeenCalledWith(
        expect.objectContaining({ backgroundBlurEnabled: true, blurIntensity: 20 }),
      )

      output.dispose?.()
      expect(cleanup).toHaveBeenCalledOnce()

      setBackgroundBlurEnabled(false)
      await nextTick()
      expect(setProcessor).toHaveBeenLastCalledWith('camera', undefined)
    } finally {
      stop()
      expect(mocks.disposeBackgroundEffects).toHaveBeenCalledOnce()
    }
  })

  it('registers and clears the mic noise cancellation processor on Flock', async () => {
    const { setProcessor, stop } = mount()
    const processedAudio = makeTrack('processed-audio', 'audio')
    const cleanup = vi.fn()
    mocks.applyNoiseCancellation.mockResolvedValue({
      stream: new FakeMediaStream([processedAudio]),
      cleanup,
    })

    try {
      setNoiseCancellationEnabled(true)
      await nextTick()
      expect(setProcessor).toHaveBeenCalledTimes(1)
      expect(setProcessor).toHaveBeenLastCalledWith('mic', expect.any(Function))

      const processor = setProcessor.mock.calls[0]?.[1]
      const output = await processor!(makeTrack('raw-audio', 'audio'), { onError: vi.fn() })
      expect(output.track).toBe(processedAudio)
      output.dispose?.()
      expect(cleanup).toHaveBeenCalledOnce()

      setNoiseCancellationEnabled(false)
      await nextTick()
      expect(setProcessor).toHaveBeenLastCalledWith('mic', undefined)
    } finally {
      stop()
      expect(mocks.stopNoiseCancellation).toHaveBeenCalledOnce()
    }
  })

  it('handles processor errors and unregisters the processor on snapshot processorError', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { setProcessor, snapshot, stop } = mount()
    setProcessor.mockRejectedValueOnce(new Error('GPU failure'))

    try {
      setBackgroundBlurEnabled(true)
      await nextTick()
      await Promise.resolve()
      expect(mocks.toastWarning).toHaveBeenCalledTimes(1)
      expect(consoleError).toHaveBeenCalledOnce()

      setNoiseCancellationEnabled(true)
      await nextTick()
      const micProcessor = setProcessor.mock.calls[1]?.[1]
      mocks.noiseError.value = 'Worklet load failed'
      mocks.applyNoiseCancellation.mockResolvedValue({
        stream: new FakeMediaStream([]),
        cleanup: vi.fn(),
      })
      await expect(
        micProcessor!(makeTrack('raw-mic', 'audio'), { onError: vi.fn() }),
      ).rejects.toThrow('Worklet load failed')

      snapshot.value = emptySnapshot({
        processorError: { code: 'processor_failed', source: 'mic', cause: new Error('boom') },
      })
      await nextTick()
      expect(setProcessor).toHaveBeenLastCalledWith('mic', undefined)
      expect(mocks.toastWarning).toHaveBeenCalledTimes(2)
    } finally {
      stop()
    }
  })
})
