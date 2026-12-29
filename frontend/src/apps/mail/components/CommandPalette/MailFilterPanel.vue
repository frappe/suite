<template>
  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="space-y-4 p-4">
      <div class="flex space-x-4">
        <FormControl
          v-if="accountOptions.length > 2"
          v-model="scope"
          type="select"
          :label="__('Account')"
          :options="accountOptions"
          class="w-full min-w-0"
        />
        <FormControl
          v-model="filter.inMailbox"
          type="select"
          :label="__('Folder')"
          :options="mailboxOptions"
          class="w-full min-w-0"
        />
      </div>
      <FormControl v-model="filter.subject" :label="__('Subject')" />
      <ContactCombobox v-model="filter.from" :label="__('From')" />
      <ContactCombobox v-model="filter.to" :label="__('To')" />
      <ContactCombobox v-model="filter.cc" :label="__('Cc')" />
      <ContactCombobox v-model="filter.bcc" :label="__('Bcc')" />
      <div class="flex space-x-4">
        <FormControl v-model="filter.after" type="date" :label="__('From date')" class="w-full" />
        <FormControl v-model="filter.before" type="date" :label="__('To date')" class="w-full" />
      </div>
      <div class="flex space-x-4">
        <FormControl
          v-model="filter.hasAttachment"
          type="select"
          :label="__('Attachments')"
          :options="attachmentOptions"
          class="w-full min-w-0"
        />
        <FormControl
          v-model="filter.isRead"
          type="select"
          :label="__('Read status')"
          :options="readStatusOptions"
          class="w-full min-w-0"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FormControl } from 'frappe-ui'
import { computed, reactive, watch } from 'vue'

import ContactCombobox from '@/apps/mail/components/Controls/ContactCombobox.vue'
import { EVERY_ACCOUNT } from '@/apps/mail/composables/useMailCommandPaletteSearch'
import { getAttachmentOptions, getReadStatusOptions } from '@/apps/mail/constants'
import { userStore } from '@/apps/mail/stores/user'

const FILTER_KEYS = [
  'inMailbox',
  'subject',
  'from',
  'to',
  'cc',
  'bcc',
  'after',
  'before',
  'hasAttachment',
  'isRead',
] as const

const filters = defineModel<Record<string, string>>('filters', {
  required: true,
})
const scope = defineModel<string>('scope', { required: true })
const { folders } = defineProps<{ folders: { id: string; _name: string }[] }>()
const store = userStore()

const attachmentOptions = getAttachmentOptions()
const readStatusOptions = getReadStatusOptions()

const filter = reactive<Record<string, string>>({
  ...Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])),
  ...filters.value,
})

watch(filter, (value) => {
  filters.value = Object.fromEntries(
    Object.entries(value)
      .map(([key, entry]) => [key, entry.trim()])
      .filter(([, entry]) => Boolean(entry)),
  )
})
watch(scope, () => {
  filter.inMailbox = filters.value.inMailbox ?? ''
})

const accountOptions = computed(() => [
  ...[...(store.userResource.data?.accounts ?? [])]
    .sort((a, b) => Number(!!b.is_personal) - Number(!!a.is_personal))
    .map(({ id, _name }) => ({ label: _name ?? id, value: id })),
  { label: __('All accounts'), value: EVERY_ACCOUNT },
])
const mailboxOptions = computed(() =>
  [{ label: __('All folders'), value: '' }].concat(
    folders.map((mailbox) => ({
      label: mailbox._name,
      value: mailbox.id,
    })),
  ),
)
</script>
