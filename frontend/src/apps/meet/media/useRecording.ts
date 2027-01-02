import { toast } from 'frappe-ui'
import { computed, ref, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import {
  captureNotice,
  type CaptureOptions,
  type RecordingState,
} from '../utils/capturePresentation'
import { errorCodeOf, type Call, type CallSnapshot } from './sdk'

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

function isRefusal(code: string): code is keyof typeof REFUSALS {
  return Object.hasOwn(REFUSALS, code)
}

function refusal(error: unknown) {
  const code = errorCodeOf(error)
  return isRefusal(code) ? REFUSALS[code]() : __('Could not start capture')
}

export function useRecording(
  client: Ref<Call | undefined>,
  snapshot: Ref<CallSnapshot | undefined>,
  allowed: () => boolean,
  transcriptionAllowed: () => boolean = () => false,
) {
  const capture = computed(() => snapshot.value?.recording)
  const isLive = computed(() => capture.value?.active === true)
  const stopping = ref(false)
  const state = computed<RecordingState | null>(() => {
    const current = capture.value
    if (!current?.active) return null
    return {
      name: current.id,
      status: stopping.value
        ? 'Stopping'
        : current.video === 'interrupted'
          ? 'Interrupted'
          : 'Recording',
      started_at: new Date(current.startedAt).toISOString(),
      video_enabled: current.video !== 'off',
      transcription_enabled: current.transcription !== 'off',
      transcription_capture_state: current.transcription === 'interrupted' ? 'failed' : 'capturing',
    }
  })
  const canManage = computed(() => allowed() && !!client.value)

  watch(isLive, (live, wasLive) => {
    if (live && !wasLive) toast.info(captureNotice(state.value))
    if (!live) stopping.value = false
  })
  watch(
    () => isLive.value && capture.value?.transcription === 'interrupted',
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
      await client.value!.recording.start({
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
      await client.value!.recording.stop()
    } catch {
      stopping.value = false
      toast.error(__('Could not stop capture'))
    }
  }

  return { state, isLive, canManage, stopping, start, stop }
}
