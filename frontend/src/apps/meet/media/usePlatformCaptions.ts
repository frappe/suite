import { toast } from 'frappe-ui'
import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { MediaSnapshot, PlatformSession } from './platformSdk'

interface CaptionLine {
  id: string
  participantId: string
  participantName: string
  text: string
  isFinal: boolean
}

export function usePlatformCaptions(
  client: Ref<PlatformSession | undefined>,
  snapshot: Ref<MediaSnapshot | undefined>,
  isInCall: () => boolean,
) {
  const active = ref(true)
  onScopeDispose(() => {
    active.value = false
  })
  const areCaptionsAvailable = computed(
    () => active.value && isInCall() && typeof client.value?.toggleCaptions === 'function',
  )
  const connected = computed(() => snapshot.value?.state === 'joined')
  const captions = computed(() => snapshot.value?.captions)
  const isCaptionsEnabled = computed(
    () => areCaptionsAvailable.value && (captions.value?.enabled ?? false),
  )
  const captionLines = shallowRef<CaptionLine[]>([])
  watch(
    () => captions.value?.items,
    (items) => {
      if (!areCaptionsAvailable.value) return
      const lines = new Map(
        captionLines.value.filter((line) => line.isFinal).map((line) => [line.id, line]),
      )
      for (const item of items ?? []) {
        const text = item.text.trim()
        if (text) {
          lines.set(item.id, {
            id: item.id,
            participantId: item.connection,
            participantName: item.displayName,
            text,
            isFinal: item.final,
          })
        }
      }
      captionLines.value = [...lines.values()].slice(-50)
    },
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
  let pendingClient: PlatformSession | undefined

  async function reconcile() {
    const instance = client.value
    if (!instance?.toggleCaptions || pendingClient === instance) return
    pendingClient = instance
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
      if (pendingClient === instance) pendingClient = undefined
    }
  }

  function toggleCaptions() {
    if (!areCaptionsAvailable.value || !connected.value) return
    desiredEnabled = pendingClient === client.value ? !desiredEnabled : !isCaptionsEnabled.value
    return reconcile()
  }

  watch(
    [client, areCaptionsAvailable],
    ([current, available], [previous, wasAvailable]) => {
      desiredEnabled = false
      captionLines.value = []
      if (
        wasAvailable &&
        !available &&
        current &&
        current === previous &&
        connected.value &&
        captions.value?.enabled
      ) {
        void current.toggleCaptions?.(false).catch(() => {})
      }
    },
    { flush: 'sync' },
  )
  watch(connected, (joined) => {
    if (joined) void reconcile()
  })

  return { areCaptionsAvailable, isCaptionsEnabled, captionLines, toggleCaptions }
}
