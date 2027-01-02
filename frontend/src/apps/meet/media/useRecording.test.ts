import { CallError } from '@frappe/finch'
import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'

import { callSnapshot } from './callFixtures'
import type { Call, CallSnapshot } from './sdk'
import { useRecording } from './useRecording'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn(), info: vi.fn() } }))

function fixture() {
  const snapshot = shallowRef<CallSnapshot>(callSnapshot())
  const show = (recording: Partial<NonNullable<CallSnapshot['recording']>>) => {
    snapshot.value = {
      ...snapshot.value,
      recording: {
        id: 'capture-1',
        active: true,
        startedAt: Date.parse('2026-12-05T10:00:00Z'),
        maxDurationMs: 3_600_000,
        video: 'recording',
        transcription: 'off',
        ...snapshot.value.recording,
        ...recording,
      },
    }
  }
  const begin = vi.fn(async (outputs: { video: boolean; transcription: boolean }) =>
    show({
      video: outputs.video ? 'recording' : 'off',
      transcription: outputs.transcription ? 'recording' : 'off',
    }),
  )
  const end = vi.fn(async () => show({ active: false }))
  const client = shallowRef(fromPartial<Call>({ recording: { start: begin, stop: end } }))
  const host = ref(true)
  const transcribe = ref(false)
  const scope = effectScope()
  const recording = scope.run(() =>
    useRecording(
      client,
      snapshot,
      () => host.value,
      () => transcribe.value,
    ),
  )!
  return { show, begin, end, host, transcribe, recording, stop: () => scope.stop() }
}

it('lets a host record video through the media session and announces it', async () => {
  const { begin, end, host, recording, stop } = fixture()
  try {
    host.value = false
    expect(recording.canManage.value).toBe(false)
    host.value = true
    expect(recording.canManage.value).toBe(true)

    await recording.start({ video_enabled: true, transcription_enabled: true, language: 'en' })
    expect(begin).toHaveBeenCalledWith({ video: true, transcription: false })
    expect(recording.state.value).toMatchObject({
      status: 'Recording',
      started_at: '2026-12-05T10:00:00.000Z',
      video_enabled: true,
      transcription_enabled: false,
    })
    await nextTick()
    expect(toast.info).toHaveBeenCalledWith('This meeting is being recorded')

    await recording.stop()
    expect(end).toHaveBeenCalledOnce()
    expect(recording.state.value).toBeNull()
  } finally {
    stop()
  }
})

it('asks the platform to transcribe only where the site attached transcription', async () => {
  const { begin, transcribe, recording, stop } = fixture()
  try {
    transcribe.value = true
    await recording.start({ video_enabled: true, transcription_enabled: true, language: 'en' })
    expect(begin).toHaveBeenCalledWith({ video: true, transcription: true })
  } finally {
    stop()
  }
})

it('tells the host when transcription stops while video recording continues', async () => {
  const { show, transcribe, recording, stop } = fixture()
  try {
    transcribe.value = true
    await recording.start({ video_enabled: true, transcription_enabled: true, language: 'en' })
    expect(recording.state.value?.transcription_capture_state).toBe('capturing')
    show({ transcription: 'interrupted' })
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
  const { begin, recording, stop } = fixture()
  try {
    begin.mockRejectedValueOnce(
      new CallError('recording_unavailable', 'no worker', { detail: 'recording_capacity' }),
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
