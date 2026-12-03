<template>
  <AppSettingsHeader
    :title="__('Notifications')"
    :description="__('Customize notifications for meeting events')"
  />
  <AppSettingsBody>
    <div class="space-y-6">
      <SettingsRow
        :title="__('Enable notification sounds')"
        :description="__('Play sounds for all meeting events')"
      >
        <Switch v-model="notificationChimesEnabled" />
      </SettingsRow>
      <SettingsRow
        :title="__('Show join and leave notifications')"
        :description="
          __(
            'Show a notification when people join or leave. Hidden in meetings with more than {0} people.',
            [PRESENCE_TOAST_MAX_PARTICIPANTS],
          )
        "
      >
        <Switch v-model="presenceToastsEnabled" />
      </SettingsRow>
    </div>
  </AppSettingsBody>
</template>

<script setup lang="ts">
import { SettingsRow, Switch } from 'frappe-ui'

import AppSettingsBody from '@/components/settings/AppSettingsBody.vue'
import AppSettingsHeader from '@/components/settings/AppSettingsHeader.vue'
import { translate as __ } from '@/platform/translation'

import {
  notificationChimesEnabled,
  presenceToastsEnabled,
} from '../../data/notificationPreferences'
import { PRESENCE_TOAST_MAX_PARTICIPANTS } from '../../utils/presenceNotifier'
</script>
