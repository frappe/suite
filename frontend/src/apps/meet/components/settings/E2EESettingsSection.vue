<template>
  <SettingsRow :title="__('End-to-end encryption')" :description="e2eeDescription">
    <Switch v-model="e2eeEnabled" :disabled="isToggleDisabled" data-testid="e2ee-toggle" />
  </SettingsRow>
</template>

<script setup lang="ts">
import { SettingsRow, Switch, toast } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useMutation } from '@/api'
import { translate as __ } from '@/platform/translation'

import { canEncryptCalls } from '../../media/callEncryption'

interface E2EESettingsSectionProps {
  meetingId: string
  busy: boolean
  refresh: () => Promise<unknown>
  globallyEnabled: boolean
}

const props = defineProps<E2EESettingsSectionProps>()

const enableEncryption = useMutation(api.meet.rooms.enableEncryption, { silent: true })

const e2eeEnabled = ref<boolean>(props.globallyEnabled)
const isConvertingToE2EE = ref(false)
const isE2EEMediaSupported = canEncryptCalls()

let syncingFromDocument = false

const e2eeDescription = computed(() => {
  if (!isE2EEMediaSupported) {
    return __('E2EE requires encoded media transform support. Update your browser to enable it.')
  }
  return __('Encrypts the next call in this meeting.')
})

const isToggleDisabled = computed(
  () =>
    isConvertingToE2EE.value ||
    props.busy ||
    enableEncryption.isPending ||
    e2eeEnabled.value ||
    !isE2EEMediaSupported,
)

watch(
  () => props.globallyEnabled,
  (enabled) => {
    syncingFromDocument = true
    e2eeEnabled.value = enabled
    syncingFromDocument = false
  },
  { immediate: true },
)

watch(
  e2eeEnabled,
  async (val, oldVal) => {
    if (syncingFromDocument) return
    if (!val || oldVal) return
    if (isConvertingToE2EE.value) return
    isConvertingToE2EE.value = true
    try {
      await enableEncryption.run({ name: props.meetingId })
      e2eeEnabled.value = true

      await props.refresh()
      toast.success(__('End-to-end encryption is enabled for the next call.'))
    } catch (error) {
      console.error('Failed to enable E2EE:', error)
      e2eeEnabled.value = false
      toast.error(__('Could not turn on end-to-end encryption'))
    } finally {
      isConvertingToE2EE.value = false
    }
  },
  { flush: 'sync' },
)
</script>
