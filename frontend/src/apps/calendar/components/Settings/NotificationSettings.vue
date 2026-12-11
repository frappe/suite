<template>
  <SettingsPage
    :title="__('Notifications')"
    :description="__('Event reminders on this device, even when Calendar is closed.')"
  >
    <div>
      <DevicePushRow app="calendar" />
    </div>
  </SettingsPage>
</template>

<script setup lang="ts">
import DevicePushRow from '@/platform/settings/DevicePushRow.vue'
import SettingsPage from '@/platform/settings/SettingsPage.vue'
import { translate as __ } from '@/platform/translation'
</script>
