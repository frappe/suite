import { toast } from 'frappe-ui'
import { computed, ref, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { RecordingState } from '../composables/useRecording'
import { captureNotice, type CaptureOptions } from '../utils/capturePresentation'
import type { MediaSnapshot, PlatformSession } from './platformSdk'

const REFUSALS = {
  action_denied: () => __('Only hosts and co-hosts can record.'),
  capture_capacity: () => __('Transcription capacity is unavailable. Try again shortly.'),
  capture_storage_limit: () => __('There is not enough storage to transcribe.'),
  capture_busy: () => __('A recording is already in progress.'),
  capture_encrypted: () => __('Capture is unavailable in end-to-end encrypted meetings'),
  recording_capacity: () => __('Recording capacity is unavailable. Try again shortly.'),
  recording_storage_limit: () => __('There is not enough storage to record.'),
  recording_unavailable: () => __('Recording could not start. Try again.'),
}

function isRefusal(code: unknown): code is keyof typeof REFUSALS {
  return typeof code === 'string' && Object.hasOwn(REFUSALS, code)
}

function refusal(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  return isRefusal(code) ? REFUSALS[code]() : __('Could not start capture')
}

/** Recording owned by the media platform: hosts start and stop it through the session. */
export function usePlatformRecording(
  client: Ref<PlatformSession | undefined>,
  snapshot: Ref<MediaSnapshot | undefined>,
  allowed: () => boolean,
  transcriptionAllowed: () => boolean = () => false,
) {
  const capture = computed(() => snapshot.value?.transcription)
  const isLive = computed(() => capture.value?.state === 'capturing')
  const stopping = ref(false)
  const state = computed<RecordingState | null>(() => {
    const current = capture.value
    if (!current || current.state !== 'capturing') return null
    return {
      name: current.capture,
      status: stopping.value ? 'Stopping' : current.video_interrupted ? 'Interrupted' : 'Recording',
      state_revision: 0,
      started_at: new Date(current.started_ms).toISOString(),
      video_enabled: current.outputs?.video ?? true,
      transcription_enabled: current.outputs?.transcription ?? false,
      transcription_capture_state: current.transcription_interrupted ? 'failed' : 'capturing',
    }
  })
  const canManage = computed(() => allowed() && typeof client.value?.toggleCapture === 'function')

  watch(isLive, (live, wasLive) => {
    if (live && !wasLive) toast.info(captureNotice(state.value))
    if (!live) stopping.value = false
  })
  watch(
    () => isLive.value && capture.value?.transcription_interrupted === true,
    (interrupted) => {
      if (interrupted)
        toast.error(
          __(
            'Transcription capture was interrupted. Missing speech will be marked in any recovered transcript.',
          ),
        )
    },
  )

  async function start(options: CaptureOptions) {
    try {
      await client.value!.toggleCapture!(true, {
        video: options.video_enabled,
        transcription: options.transcription_enabled && transcriptionAllowed(),
      })
    } catch (error) {
      toast.error(refusal(error))
      return { status: 'Rejected' }
    }
  }

  async function stop() {
    stopping.value = true
    try {
      await client.value!.toggleCapture!(false)
    } catch {
      stopping.value = false
      toast.error(__('Could not stop capture'))
    }
  }

  return { state, isLive, canManage, stopping, start, stop }
}
