<template>
  <AppSettingsHeader
    :title="__('Notifications')"
    :description="__('Customize notifications for meeting events')"
  />
  <AppSettingsBody>
    <div class="space-y-6">
      <SettingsRow
        :title="__('Enable notification sounds')"
        :description="
          __('Fewer sounds play in meetings with more than {0} people.', [
            BUSY_MEETING_PARTICIPANTS,
          ])
        "
      >
        <Switch v-model="notificationChimesEnabled" />
      </SettingsRow>
      <SettingsRow
        :title="__('Lobby requests')"
        :description="__('When someone is waiting for you to let them in')"
      >
        <Switch v-model="lobbyChimeEnabled" :disabled="!notificationChimesEnabled" />
      </SettingsRow>
      <SettingsRow
        :title="__('Chat and polls')"
        :description="__('When a new conversation or poll starts while chat is closed')"
      >
        <Switch v-model="chatChimeEnabled" :disabled="!notificationChimesEnabled" />
      </SettingsRow>
      <SettingsRow
        :title="__('Raised hands')"
        :description="__('When you are hosting or presenting')"
      >
        <Switch v-model="handChimeEnabled" :disabled="!notificationChimesEnabled" />
      </SettingsRow>
      <SettingsRow
        :title="__('Someone joins')"
        :description="__('When the first person joins you')"
      >
        <Switch v-model="joinChimeEnabled" :disabled="!notificationChimesEnabled" />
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

import { BUSY_MEETING_PARTICIPANTS } from '../../chimes/meetingChimes'
import {
  chatChimeEnabled,
  handChimeEnabled,
  joinChimeEnabled,
  lobbyChimeEnabled,
  notificationChimesEnabled,
  presenceToastsEnabled,
} from '../../data/notificationPreferences'
import { PRESENCE_TOAST_MAX_PARTICIPANTS } from '../../utils/presenceNotifier'
</script>
