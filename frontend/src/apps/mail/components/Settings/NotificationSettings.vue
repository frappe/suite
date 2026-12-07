<template>
  <SettingsPage :title="__('Notifications')">
    <div class="flex flex-col gap-10">
      <div>
        <SettingsRow :title="__('Allow on this device')">
          <Switch
            :model-value="push.enabled.value"
            :disabled="push.switching.value"
            :aria-label="__('Allow notifications on this device')"
            @update:model-value="push.toggle"
          />
        </SettingsRow>
      </div>
      <SettingsSection v-if="classified" :title="__('Inbox categories')">
        <div>
          <SettingsRow :title="primary.label">
            <Switch :model-value="true" disabled :aria-label="primary.label" />
          </SettingsRow>
          <SettingsRow v-for="choice in choices" :key="choice.category" :title="choice.label">
            <Switch
              :model-value="choice.on"
              :disabled="!choice.tab"
              :aria-label="choice.label"
              @update:model-value="(on: boolean) => setCategory(choice.category, on)"
            />
          </SettingsRow>
        </div>
      </SettingsSection>
      <SettingsSection v-if="screening" :title="__('Senders')">
        <div>
          <SettingsRow :title="__('Unknown senders')">
            <Switch
              :model-value="unknownSenders"
              :aria-label="__('Unknown senders')"
              @update:model-value="setUnknownSenders"
            />
          </SettingsRow>
        </div>
      </SettingsSection>
    </div>
  </SettingsPage>
</template>

<script setup lang="ts">
import { SettingsRow, Switch } from 'frappe-ui'

import { useNotificationChoice } from '@/apps/mail/composables/useInboxTabs'
import { useDevicePushSwitch } from '@/platform/pwa'
import SettingsPage from '@/platform/settings/SettingsPage.vue'
import SettingsSection from '@/platform/settings/SettingsSection.vue'
import { translate as __ } from '@/platform/translation'

const push = useDevicePushSwitch('mail')
const { classified, primary, choices, screening, unknownSenders, setCategory, setUnknownSenders } =
  useNotificationChoice()
</script>
