<template>
  <div class="flex min-w-0 flex-col gap-5">
    <TabButtons v-model="kind" :options="KINDS" />
    <MailExport v-if="kind === 'mail'" />
    <ContactsExport v-else-if="kind === 'contacts'" />
    <CalendarExport v-else />
  </div>
</template>

<script setup lang="ts">
import { TabButtons } from 'frappe-ui'
import { ref } from 'vue'

import { CalendarExport } from '@/apps/calendar'
import { ContactsExport, MailExport } from '@/apps/mail'
import { translate as __ } from '@/platform/translation'

const KINDS = [
  { label: __('Mail'), value: 'mail' },
  { label: __('Contacts'), value: 'contacts' },
  { label: __('Calendar'), value: 'calendar' },
]
const kind = ref('mail')
</script>
