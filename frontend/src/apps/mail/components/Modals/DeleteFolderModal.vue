<template>
  <AdaptiveDialog
    v-model:open="show"
    v-bind="{
      title: __('Delete {0}', [mailbox?._name ?? '']),
      message: __(
        `Are you sure you want to delete '{0}'? Mail in this folder will be deleted for good.`,
        [mailbox?._name ?? ''],
      ),
      icon: 'lucide-alert-triangle',
      theme: 'amber' as const,
      actions: [{ label: __('Confirm'), theme: 'red' as const, onClick: deleteFolderSubmit }],
    }"
  />
</template>

<script setup lang="ts">
import { api, useMutation, type InputOf } from '@/api'
import { userStore } from '@/apps/mail/stores/user'
import type { MailboxData } from '@/apps/mail/types'
import { raiseToast } from '@/apps/mail/utils'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

const show = defineModel<boolean>({ required: true })
const { mailbox } = defineProps<{
  mailbox?: MailboxData
}>()
const store = userStore()
const deleteFolder = useMutation(api.mail.mailboxes.delete)
async function deleteFolderSubmit() {
  if (!mailbox) return
  const input: InputOf<typeof api.mail.mailboxes.delete> = {
    account: store.accountId,
    id: mailbox.id,
    name: mailbox._name,
  }
  await deleteFolder.run(input)
  raiseToast(__('Folder deleted'))
  show.value = false
}
</script>
