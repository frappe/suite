import { toast } from 'frappe-ui'
import { expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'

import type { MediaSnapshot, PlatformSession } from './platformSdk'
import { usePlatformRecording } from './usePlatformRecording'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn(), info: vi.fn() } }))

function fixture() {
  const snapshot = shallowRef<MediaSnapshot>({
    state: 'joined',
    participants: [],
    publications: [],
    remoteTracks: [],
    localTracks: {},
    visibleCameraLimit: 16,
  })
  const toggleCapture = vi.fn(
    async (enabled: boolean, outputs = { video: true, transcription: false }) => {
      snapshot.value = {
        ...snapshot.value,
        transcription: {
          capture: 'capture-1',
          state: enabled ? 'capturing' : 'stopped',
          started_ms: Date.parse('2026-12-05T10:00:00Z'),
          max_ms: 3_600_000,
          outputs,
        },
      }
    },
  )
  const client = shallowRef<PlatformSession>({
    getSnapshot: () => snapshot.value,
    subscribe: () => () => {},
    join: vi.fn(),
    leave: vi.fn(),
    setSource: vi.fn(),
    selectDevice: vi.fn(),
    selectSpeaker: vi.fn(),
    setReceiverDemand: vi.fn(),
    speakerSupported: false,
    toggleCapture,
  })
  const host = ref(true)
  const transcribe = ref(false)
  const scope = effectScope()
  const recording = scope.run(() =>
    usePlatformRecording(
      client,
      snapshot,
      () => host.value,
      () => transcribe.value,
    ),
  )!
  return { snapshot, toggleCapture, host, transcribe, recording, stop: () => scope.stop() }
}

it('lets a host record video through the media session and announces it', async () => {
  const { toggleCapture, host, recording, stop } = fixture()
  try {
    host.value = false
    expect(recording.canManage.value).toBe(false)
    host.value = true
    expect(recording.canManage.value).toBe(true)

    await recording.start({ video_enabled: true, transcription_enabled: true, language: 'en' })
    expect(toggleCapture).toHaveBeenCalledWith(true, { video: true, transcription: false })
    expect(recording.state.value).toMatchObject({
      status: 'Recording',
      started_at: '2026-12-05T10:00:00.000Z',
      video_enabled: true,
      transcription_enabled: false,
    })
    await nextTick()
    expect(toast.info).toHaveBeenCalledWith('This meeting is being recorded')

    await recording.stop()
    expect(toggleCapture).toHaveBeenLastCalledWith(false)
    expect(recording.state.value).toBeNull()
  } finally {
    stop()
  }
})

it('asks the platform to transcribe only where the site attached transcription', async () => {
  const { toggleCapture, transcribe, recording, stop } = fixture()
  try {
    transcribe.value = true
    await recording.start({ video_enabled: true, transcription_enabled: true, language: 'en' })
    expect(toggleCapture).toHaveBeenCalledWith(true, { video: true, transcription: true })
  } finally {
    stop()
  }
})

it('tells the host when transcription stops while video recording continues', async () => {
  const { snapshot, transcribe, recording, stop } = fixture()
  try {
    transcribe.value = true
    await recording.start({ video_enabled: true, transcription_enabled: true, language: 'en' })
    expect(recording.state.value?.transcription_capture_state).toBe('capturing')
    snapshot.value = {
      ...snapshot.value,
      transcription: { ...snapshot.value.transcription!, transcription_interrupted: true },
    }
    await nextTick()
    expect(recording.state.value).toMatchObject({
      status: 'Recording',
      transcription_capture_state: 'failed',
    })
    expect(toast.error).toHaveBeenCalledWith(
      'Transcription capture was interrupted. Missing speech will be marked in any recovered transcript.',
    )
  } finally {
    stop()
  }
})

it('keeps the dialog open with the platform refusal when recording cannot start', async () => {
  const { toggleCapture, recording, stop } = fixture()
  try {
    toggleCapture.mockRejectedValueOnce(
      Object.assign(new Error('no worker'), { code: 'recording_capacity' }),
    )
    await expect(
      recording.start({ video_enabled: true, transcription_enabled: false, language: 'en' }),
    ).resolves.toEqual({ status: 'Rejected' })
    expect(toast.error).toHaveBeenCalledWith(
      'Recording capacity is unavailable. Try again shortly.',
    )
    expect(recording.state.value).toBeNull()
  } finally {
    stop()
  }
})
