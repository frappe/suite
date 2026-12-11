<template>
  <AppSettingsHeader :title="__('Advanced')" />
  <AppSettingsBody>
    <div>
      <SettingsDialogRow
        :title="__('Import')"
        section="calendar.advanced.import"
        :description="__('Bring events in from a file.')"
        :action="__('Import')"
      >
        <ImportSettings />
      </SettingsDialogRow>
      <SettingsDialogRow
        :title="__('Export')"
        section="calendar.advanced.export"
        :description="__('Download a copy of your events.')"
        :action="__('Export')"
      >
        <ExportSettings />
      </SettingsDialogRow>
      <SettingsDialogRow
        v-if="config.server_url"
        :title="__('Calendar client setup')"
        section="calendar.advanced.client-setup"
        :description="__('Server details for apps such as Thunderbird or Apple Calendar.')"
        :action="__('Show')"
        size="xl"
      >
        <template #default="{ close }">
          <div class="flex flex-col gap-4">
            <p class="text-ink-gray-6 text-base">
              {{
                __(
                  'Use these CalDAV details to connect a third-party calendar client such as Thunderbird or Apple Calendar. Clients that support autodiscovery only need the Server URL; others take the full Calendar URL.',
                )
              }}
            </p>

            <CopyControl :label="__('Server URL')" :value="config.server_url" />
            <CopyControl :label="__('Calendar URL')" :value="config.calendar_url ?? ''" />
            <CopyControl :label="__('Username')" :value="config.username ?? ''" />
            <template v-if="hasMailDirectory">
              <p class="text-ink-gray-5 text-sm">
                {{ __('For the password, use an app password, not your Suite password.') }}
              </p>
              <Button
                class="self-start"
                :label="__('Create an app password')"
                @click="createAppPassword(close)"
              />
            </template>
            <p v-else class="text-ink-gray-5 text-sm">
              {{ __('For the password, use the password of your mail account.') }}
            </p>
          </div>
        </template>
      </SettingsDialogRow>
    </div>
  </AppSettingsBody>
</template>
<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import { api, useQuery } from '@/api'
import ExportSettings from '@/apps/calendar/components/Settings/ExportSettings.vue'
import ImportSettings from '@/apps/calendar/components/Settings/ImportSettings.vue'
import CopyControl from '@/components/CopyControl.vue'
import AppSettingsBody from '@/components/settings/AppSettingsBody.vue'
import AppSettingsHeader from '@/components/settings/AppSettingsHeader.vue'
import { useSession } from '@/platform/session'
import { openSettings } from '@/platform/settings'
import SettingsDialogRow from '@/platform/settings/SettingsDialogRow.vue'

const clientConfig = useQuery(api.mail.calendar.clientConfig)

const config = computed(() => clientConfig.data ?? {})
const session = useSession()
const hasMailDirectory = computed(() => !!session.user.value?.is_mail_directory_configured)
function createAppPassword(close: () => void) {
  close()
  openSettings('mail.advanced', 'app-passwords')
}
</script>
