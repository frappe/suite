import { toast } from 'frappe-ui'
import { computed, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { MediaSnapshot, PlatformSession } from './platformSdk'

export function usePlatformCaptions(
  client: Ref<PlatformSession | undefined>,
  snapshot: Ref<MediaSnapshot | undefined>,
  isInCall: () => boolean,
) {
  const areCaptionsAvailable = computed(
    () => isInCall() && typeof client.value?.toggleCaptions === 'function',
  )
  const connected = computed(() => snapshot.value?.state === 'joined')
  const captions = computed(() => snapshot.value?.captions)
  const isCaptionsEnabled = computed(
    () => areCaptionsAvailable.value && (captions.value?.enabled ?? false),
  )
  const captionLines = computed(() =>
    (captions.value?.items ?? [])
      .filter((item) => item.text.trim())
      .map((item) => ({
        id: item.id,
        participantId: item.connection,
        participantName: item.displayName,
        text: item.text.trim(),
        isFinal: item.final,
      })),
  )
  const failure = computed(() => {
    if (!isCaptionsEnabled.value) return
    const statuses = Object.values(captions.value?.sources ?? {})
    if (statuses.includes('capacity') || statuses.includes('overloaded')) return 'capacity'
    if (statuses.includes('unavailable') || statuses.includes('expired')) return 'unavailable'
  })
  watch(failure, (status) => {
    if (status === 'capacity') {
      toast.error(__('Live captions are at capacity.'))
    } else if (status === 'unavailable') {
      toast.error(__('Live captions are temporarily unavailable.'))
    }
  })

  let desiredEnabled = false
  let pending = false

  async function reconcile() {
    if (pending) return
    const instance = client.value
    if (!instance?.toggleCaptions) return
    pending = true
    try {
      while (
        instance === client.value &&
        areCaptionsAvailable.value &&
        connected.value &&
        desiredEnabled !== isCaptionsEnabled.value
      ) {
        const requested = desiredEnabled
        try {
          await instance.toggleCaptions(requested)
          if (connected.value && isCaptionsEnabled.value !== requested) {
            throw new Error('Caption subscription was not applied')
          }
        } catch (error) {
          if (instance !== client.value || !areCaptionsAvailable.value || !connected.value) return
          if (requested !== desiredEnabled) continue
          desiredEnabled = isCaptionsEnabled.value
          const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
          if (code === 'captions_unavailable') {
            toast.error(__('Live captions are temporarily unavailable.'))
          } else if (code === 'captions_encrypted') {
            toast.error(__('Captions are unavailable in end-to-end encrypted calls.'))
          } else {
            toast.error(
              requested ? __('Could not turn on captions') : __('Could not turn off captions'),
            )
          }
        }
      }
    } finally {
      pending = false
    }
  }

  function toggleCaptions() {
    if (!areCaptionsAvailable.value || !connected.value) return
    desiredEnabled = !desiredEnabled
    return reconcile()
  }

  watch(
    [client, areCaptionsAvailable],
    () => {
      desiredEnabled = false
    },
    { flush: 'sync' },
  )
  watch(connected, (joined) => {
    if (joined) void reconcile()
  })

  return { areCaptionsAvailable, isCaptionsEnabled, captionLines, toggleCaptions }
}
