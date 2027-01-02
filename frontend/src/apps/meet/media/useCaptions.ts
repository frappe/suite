import { toast } from 'frappe-ui'
import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { errorCodeOf, type Call, type CallSnapshot } from './sdk'

interface CaptionLine {
  id: string
  participantId: string
  participantName: string
  text: string
  isFinal: boolean
}

export function useCaptions(
  client: Ref<Call | undefined>,
  snapshot: Ref<CallSnapshot | undefined>,
  isInCall: () => boolean,
) {
  const active = ref(true)
  onScopeDispose(() => {
    active.value = false
  })
  const areCaptionsAvailable = computed(() => active.value && isInCall() && !!client.value)
  const connected = computed(() => snapshot.value?.status === 'joined')
  const captions = computed(() => snapshot.value?.captions)
  const isCaptionsEnabled = computed(
    () => areCaptionsAvailable.value && (captions.value?.enabled ?? false),
  )
  const captionLines = shallowRef<CaptionLine[]>([])
  watch(
    () => captions.value?.lines,
    (current) => {
      if (!areCaptionsAvailable.value) return
      const lines = new Map(
        captionLines.value.filter((line) => line.isFinal).map((line) => [line.id, line]),
      )
      for (const item of current ?? []) {
        const text = item.text.trim()
        if (text) {
          lines.set(item.id, {
            id: item.id,
            participantId: item.participantId,
            participantName: item.name,
            text,
            isFinal: item.isFinal,
          })
        }
      }
      captionLines.value = [...lines.values()].slice(-50)
    },
  )
  const failure = computed(() => (isCaptionsEnabled.value ? captions.value?.problem : undefined))
  watch(failure, (status) => {
    if (status === 'capacity') {
      toast.error(__('Live captions are at capacity.'))
    } else if (status === 'unavailable') {
      toast.error(__('Live captions are temporarily unavailable.'))
    }
  })

  let pending: { client: Call; enabled: boolean } | undefined

  async function toggleCaptions() {
    const instance = client.value
    if (!instance || !areCaptionsAvailable.value || !connected.value) return
    const enabled = pending?.client === instance ? !pending.enabled : !isCaptionsEnabled.value
    const request = (pending = { client: instance, enabled })
    try {
      await (enabled ? instance.captions.enable() : instance.captions.disable())
    } catch (error) {
      if (pending !== request || !areCaptionsAvailable.value || !connected.value) return
      const code = errorCodeOf(error)
      if (code === 'captions_unavailable') {
        toast.error(__('Live captions are temporarily unavailable.'))
      } else if (code === 'captions_encrypted') {
        toast.error(__('Captions are unavailable in end-to-end encrypted calls.'))
      } else {
        toast.error(enabled ? __('Could not turn on captions') : __('Could not turn off captions'))
      }
    } finally {
      if (pending === request) pending = undefined
    }
  }

  watch(
    [client, areCaptionsAvailable],
    ([current, available], [previous, wasAvailable]) => {
      pending = undefined
      captionLines.value = []
      if (
        wasAvailable &&
        !available &&
        current &&
        current === previous &&
        connected.value &&
        captions.value?.enabled
      ) {
        void current.captions.disable().catch(() => {})
      }
    },
    { flush: 'sync' },
  )

  return { areCaptionsAvailable, isCaptionsEnabled, captionLines, toggleCaptions }
}
