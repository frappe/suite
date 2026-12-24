<template>
  <AppSettingsHeader :title="__('Import and export')" />
  <AppSettingsBody>
    <div>
      <SettingsDialogRow
        :title="__('Import')"
        section="mail.import-export.import"
        :description="__('Bring in mail or contacts from a file.')"
        :action="__('Import')"
      >
        <ImportSettings />
      </SettingsDialogRow>
      <SettingsDialogRow
        :title="__('Import from another account')"
        section="mail.import-export.provider"
        :description="
          __('Copy your mail straight from Gmail, iCloud, Yahoo or another mail server.')
        "
        :action="__('Import')"
      >
        <ProviderImportSettings />
      </SettingsDialogRow>
      <SettingsDialogRow
        :title="__('Export')"
        section="mail.import-export.export"
        :description="__('Download a copy of your mail or contacts.')"
        :action="__('Export')"
      >
        <ExportSettings />
      </SettingsDialogRow>
    </div>
  </AppSettingsBody>
</template>

<script setup lang="ts">
import ExportSettings from '@/apps/mail/components/Settings/ExportSettings.vue'
import ImportSettings from '@/apps/mail/components/Settings/ImportSettings.vue'
import ProviderImportSettings from '@/apps/mail/components/Settings/ProviderImportSettings.vue'
import AppSettingsBody from '@/components/settings/AppSettingsBody.vue'
import AppSettingsHeader from '@/components/settings/AppSettingsHeader.vue'
import SettingsDialogRow from '@/platform/settings/SettingsDialogRow.vue'
import { translate as __ } from '@/platform/translation'
</script>
