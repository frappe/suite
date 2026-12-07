<template>
  <SettingsRow :title="__('Allow on this device')">
    <Switch
      :model-value="push.enabled.value"
      :disabled="push.switching.value"
      :aria-label="__('Allow notifications on this device')"
      @update:model-value="push.toggle"
    />
  </SettingsRow>
</template>

<script setup lang="ts">
import { SettingsRow, Switch } from 'frappe-ui'

import { useDevicePushSwitch, type PushApp } from '@/platform/pwa'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ app: PushApp }>()

const push = useDevicePushSwitch(props.app)
</script>
