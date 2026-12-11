<template>
  <AppSettingsHeader :title="__('Advanced')" />
  <AppSettingsBody>
    <div>
      <SettingsDialogRow
        :title="__('Rules')"
        section="mail.advanced.rules"
        :description="__('Scripts that sort and file incoming mail for you.')"
        :action="__('Manage')"
        size="xl"
      >
        <AutomationSettings />
      </SettingsDialogRow>
      <SettingsDialogRow
        :title="__('Login details')"
        section="mail.advanced.login-details"
        :description="__('The username and app password Mail connects with.')"
        :action="__('Edit')"
      >
        <template #default="{ close }">
          <CredentialsSettings @saved="close" />
        </template>
      </SettingsDialogRow>
      <MailClientSettings />
      <template v-if="hasMailDirectory">
        <SettingsDialogRow
          :title="__('App passwords')"
          section="mail.advanced.app-passwords"
          :description="__('Passwords for mail apps such as Thunderbird or the Gmail app.')"
          :action="__('Manage')"
          size="xl"
        >
          <CredentialList kind="app_password">
            <template #heading="{ add }">
              <p class="mb-3 text-base text-ink-gray-6">
                {{
                  __(
                    'Mail apps sign in with an app password instead of your account password. Give each app its own, so you can revoke one without affecting the others.',
                  )
                }}
              </p>
              <SettingsDialogActions>
                <Button variant="solid" :label="__('New app password')" @click="add" />
              </SettingsDialogActions>
            </template>
          </CredentialList>
        </SettingsDialogRow>
        <SettingsDialogRow
          :title="__('Mail API keys')"
          section="mail.advanced.mail-api-keys"
          :description="__('Keys that let your scripts and apps reach your mail.')"
          :action="__('Manage')"
          size="xl"
        >
          <CredentialList kind="api_key">
            <template #heading="{ add }">
              <p class="mb-3 text-base text-ink-gray-6">
                {{
                  __(
                    'Scripts and apps can reach your mail with an API key. Revoke a key when you no longer use it.',
                  )
                }}
              </p>
              <SettingsDialogActions>
                <Button variant="solid" :label="__('New API key')" @click="add" />
              </SettingsDialogActions>
            </template>
          </CredentialList>
        </SettingsDialogRow>
      </template>
      <SettingsDialogRow
        :title="__('Push subscriptions')"
        section="mail.advanced.push-subscriptions"
        :description="__('The devices and apps that are told when your mail changes.')"
        :action="__('Manage')"
        size="2xl"
      >
        <PushSubscriptionSettings />
      </SettingsDialogRow>
    </div>
  </AppSettingsBody>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import CredentialList from '@/apps/mail/components/CredentialList.vue'
import AutomationSettings from '@/apps/mail/components/Settings/AutomationSettings.vue'
import CredentialsSettings from '@/apps/mail/components/Settings/CredentialsSettings.vue'
import MailClientSettings from '@/apps/mail/components/Settings/MailClientSettings.vue'
import PushSubscriptionSettings from '@/apps/mail/components/Settings/PushSubscriptionSettings.vue'
import AppSettingsBody from '@/components/settings/AppSettingsBody.vue'
import AppSettingsHeader from '@/components/settings/AppSettingsHeader.vue'
import { useSession } from '@/platform/session'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import SettingsDialogRow from '@/platform/settings/SettingsDialogRow.vue'
import { translate as __ } from '@/platform/translation'

const session = useSession()
const hasMailDirectory = computed(() => !!session.user.value?.is_mail_directory_configured)
</script>
