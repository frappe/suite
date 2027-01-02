<template>
  <div class="overflow-y-auto rounded-4 border text-sm sm:max-h-96 sm:w-96 sm:border-0">
    <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3">
      <template v-for="field in fields" :key="field.label">
        <span class="text-ink-gray-4 text-p-sm whitespace-nowrap">
          {{ field.label }}
        </span>
        <span class="text-ink-gray-7 text-p-sm break-words">{{ field.value }}</span>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue'

import type { Mail } from '@/apps/mail/types'
import { getGroupedRecipients } from '@/apps/mail/utils'

const dayjs = inject<typeof import('dayjs')>('$dayjs')
if (!dayjs) throw new Error('Missing required date formatter provider')

const { mail } = defineProps<{ mail: Mail }>()

const recipients = computed(() => getGroupedRecipients(mail.recipients, true, true))

const fields = computed(() =>
  [
    { label: __('from'), value: sender.value },
    { label: __('to'), value: recipients.value.to },
    { label: __('cc'), value: recipients.value.cc },
    { label: __('bcc'), value: recipients.value.bcc },
    { label: __('reply to'), value: divertedReplyTo.value },
    { label: __('subject'), value: mail.subject },
    { label: __('date'), value: formattedDate.value },
  ].filter((field) => field.value),
)

const sender = computed(() =>
  mail.from_name ? `${mail.from_name} <${mail.from_email}>` : mail.from_email,
)

const divertedReplyTo = computed(() => {
  const diverted = mail.reply_to
    .map((rt) => rt.email)
    .filter((email) => email.toLowerCase() !== mail.from_email.toLowerCase())
  return diverted.join(', ')
})

const formattedDate = computed(() => dayjs(mail.received_at).format('ddd, MMM D, YYYY · h:mm A'))
</script>
