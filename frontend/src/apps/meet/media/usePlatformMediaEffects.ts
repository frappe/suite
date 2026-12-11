import { toast } from 'frappe-ui'
import { computed, onScopeDispose, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import {
  useBackgroundEffects,
  type BackgroundEffectOptions,
} from '../composables/useBackgroundEffects'
import { useNoiseCancellation } from '../composables/useNoiseCancellation'
import {
  autoFramingEnabled,
  autoFramingPaused,
  backgroundBlurEnabled,
  backgroundImageEnabled,
  blurIntensity,
  selectedBackgroundImage,
} from '../data/backgroundEffects'
import { noiseCancellationEnabled } from '../data/mediaPreferences'
import type { LocalInput, MediaProcessor, MediaSnapshot, PlatformSession } from './platformSdk'

const isObsoleteError = (cause: unknown): boolean =>
  cause !== null &&
  typeof cause === 'object' &&
  'code' in cause &&
  cause.code === 'obsolete_capture'

function checkedTrack(
  result: { stream: MediaStream; cleanup: () => void },
  errorMessage: string | null,
  kind: 'video' | 'audio',
): MediaStreamTrack {
  if (errorMessage) {
    result.cleanup()
    throw new Error(errorMessage)
  }
  const track =
    kind === 'video' ? result.stream.getVideoTracks()[0] : result.stream.getAudioTracks()[0]
  if (!track) {
    result.cleanup()
    throw new Error(`Processor returned no ${kind} track`)
  }
  return track
}

export function usePlatformMediaEffects(
  client: Ref<PlatformSession | undefined>,
  snapshot: Ref<MediaSnapshot | undefined>,
): void {
  const backgroundEffects = useBackgroundEffects({ autoCleanupOnUnmount: false })
  const noiseCancellation = useNoiseCancellation()

  const cameraOptions = computed<BackgroundEffectOptions>(() => ({
    backgroundBlurEnabled: backgroundBlurEnabled.value,
    backgroundImageEnabled: backgroundImageEnabled.value,
    selectedBackgroundImage: selectedBackgroundImage.value || null,
    blurIntensity: blurIntensity.value,
    autoFramingEnabled: autoFramingEnabled.value,
    autoFramingPaused: autoFramingPaused.value,
  }))

  const cameraEffectEnabled = computed(
    () => backgroundBlurEnabled.value || backgroundImageEnabled.value || autoFramingEnabled.value,
  )

  const applied: Partial<Record<LocalInput, PlatformSession>> = {}
  let activeCameraSession: Awaited<
    ReturnType<typeof backgroundEffects.applyBackgroundEffects>
  > | null = null

  function notifyProcessorFailure(source: LocalInput) {
    toast.warning(
      source === 'mic'
        ? __('Could not use noise cancellation. Using the microphone without it.')
        : __('Could not apply background effects. Using the original video.'),
    )
  }

  function handleSetProcessorError(source: LocalInput, cause: unknown) {
    if (isObsoleteError(cause)) return
    console.error(`Failed to update ${source} processor:`, cause)
    notifyProcessorFailure(source)
  }

  const cameraProcessor: MediaProcessor = async (raw) => {
    const result = await backgroundEffects.applyBackgroundEffects(
      new MediaStream([raw]),
      cameraOptions.value,
    )
    const track = checkedTrack(result, backgroundEffects.error.value, 'video')
    activeCameraSession = result
    return {
      track,
      dispose: () => {
        if (activeCameraSession === result) activeCameraSession = null
        result.cleanup()
      },
    }
  }

  const micProcessor: MediaProcessor = async (raw) => {
    const result = await noiseCancellation.applyNoiseCancellation(new MediaStream([raw]))
    const track = checkedTrack(result, noiseCancellation.error.value, 'audio')
    return { track, dispose: result.cleanup }
  }

  const processors: Record<LocalInput, MediaProcessor> = {
    camera: cameraProcessor,
    mic: micProcessor,
  }

  function sync(
    source: LocalInput,
    instance: PlatformSession | undefined,
    enabled: boolean,
  ): boolean {
    if (!instance?.setProcessor) {
      delete applied[source]
      return false
    }
    if (enabled) {
      if (applied[source] === instance) return true
      applied[source] = instance
      void instance.setProcessor(source, processors[source]).catch((c: unknown) => {
        if (applied[source] === instance) delete applied[source]
        handleSetProcessorError(source, c)
      })
      return false
    }
    if (applied[source] === instance) {
      delete applied[source]
      void instance
        .setProcessor(source, undefined)
        .catch((c: unknown) => handleSetProcessorError(source, c))
    }
    return false
  }

  watch(
    [client, cameraOptions],
    ([instance]) => {
      if (sync('camera', instance, cameraEffectEnabled.value) && activeCameraSession) {
        void activeCameraSession.updateOptions(cameraOptions.value).catch((c: unknown) => {
          console.error('Failed to update background effects:', c)
        })
      }
    },
    { immediate: true },
  )

  watch(
    [client, noiseCancellationEnabled],
    ([instance, enabled]) => {
      sync('mic', instance, enabled)
    },
    { immediate: true },
  )

  watch(
    () => snapshot.value?.processorError,
    (processorError) => {
      if (!processorError) return
      const { source } = processorError
      const instance = applied[source] ?? client.value
      delete applied[source]
      if (instance?.setProcessor) {
        void instance.setProcessor(source, undefined).catch(() => undefined)
      }
      notifyProcessorFailure(source)
    },
    { immediate: true },
  )

  onScopeDispose(() => {
    activeCameraSession = null
    delete applied.camera
    delete applied.mic
    void backgroundEffects.dispose()
    noiseCancellation.stopProcessing()
  })
}
