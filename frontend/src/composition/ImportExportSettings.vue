<template>
  <SettingsTabHeader :title="__('Import and export')" />
  <SettingsTabContent>
    <div>
      <SettingsDialogRow
        :title="__('Import from another account')"
        section="account.import-export.import"
        :description="
          __(
            'Copy your mail, calendars, contacts and filters from another account, or from a Maildir or Google Takeout archive.',
          )
        "
        :action="__('Import')"
      >
        <ProviderImport />
      </SettingsDialogRow>
      <SettingsDialogRow
        :title="__('Export')"
        section="account.import-export.export"
        :description="__('Download a copy of your mail, contacts or calendar.')"
        :action="__('Export')"
      >
        <ExportSettings />
      </SettingsDialogRow>
    </div>
  </SettingsTabContent>
</template>

<script setup lang="ts">
import { ProviderImport } from '@/apps/mail'
import ExportSettings from '@/composition/ExportSettings.vue'
import SettingsDialogRow from '@/platform/settings/SettingsDialogRow.vue'
import { translate as __ } from '@/platform/translation'
import SettingsTabContent from '@/shell/settings/SettingsTabContent.vue'
import SettingsTabHeader from '@/shell/settings/SettingsTabHeader.vue'
</script>
