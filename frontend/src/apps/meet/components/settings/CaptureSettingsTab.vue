<template>
  <SettingsHeader
    :title="__('Capture')"
    :description="__('Choose default transcription and summary behavior for your meetings')"
  />
  <SettingsBody>
    <div class="space-y-6 pt-6">
      <SettingsRow
        :title="__('Remember transcription')"
        :description="__('Start with transcription enabled in the capture dialog')"
      >
        <Switch
          :model-value="prefs.data?.transcription_enabled ?? false"
          :disabled="loading"
          @update:model-value="update({ transcription_enabled: Boolean($event) })"
        />
      </SettingsRow>
      <SettingsRow
        :title="__('Summarize my transcripts')"
        :description="
          summaryAvailable
            ? __('Create an editable Writer summary after each transcript is delivered')
            : __('Meeting summaries are not configured on this site')
        "
      >
        <Switch
          :model-value="summaryEnabled"
          :disabled="loading || (!summaryAvailable && !summaryEnabled)"
          @update:model-value="update({ summary_enabled: Boolean($event) })"
        />
      </SettingsRow>
    </div>
  </SettingsBody>
</template>

<script setup lang="ts">
import { SettingsBody, SettingsHeader, SettingsRow, Switch, toast } from 'frappe-ui'
import { computed } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { translate as __ } from '@/platform/translation'

import { refusalOr } from '../../utils/error'

const prefs = useQuery(api.meet.capture.preferences)
const savePrefs = useMutation(api.meet.capture.setPreferences)
const loading = computed(() => prefs.status === 'pending' || savePrefs.isPending)
const summaryAvailable = computed(() => Boolean(prefs.data?.summary_available))
const summaryEnabled = computed(() => Boolean(prefs.data?.summary_enabled))

async function update(patch: { transcription_enabled?: boolean; summary_enabled?: boolean }) {
  try {
    await savePrefs.run(patch)
  } catch (error) {
    toast.error(refusalOr(error, __('Could not save capture preferences')))
  }
}
</script>
