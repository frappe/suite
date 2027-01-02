<template>
  <Dialog
    v-model:open="show"
    :dismissible="!convert.isPending"
    :show-close-button="!convert.isPending"
    v-bind="{
      title: __('Convert to group'),
      message: __(
        'The Mail account and its mail are deleted, and a group is created with the same email addresses. Mail is not moved to the group. Back up the mail you need first, then import it afterwards.',
      ),
      size: 'xl' as const,
      icon: 'lucide-alert-triangle',
      theme: 'amber' as const,
      actions: accountDeleted
        ? []
        : [
            {
              label: __('Convert to group'),
              variant: 'solid' as const,
              theme: 'red' as const,
              disabled: !address || confirmation !== address,
              loading: convert.isPending,
              onClick: convertSubmit,
            },
          ],
    }"
  >
    <template #default>
      <template v-if="!accountDeleted">
        <p class="mb-3 text-base text-ink-gray-8">{{ address }}</p>
        <FormControl
          v-model="confirmation"
          :label="__('Type the account address')"
          :description="
            __(
              'Messages and memberships are permanently removed. The Suite user and Drive files remain.',
            )
          "
        />
      </template>
      <ErrorMessage :message="outcomeError || convert.error?.message" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api, useMutation } from '@/api'
import { raiseToast } from '@/apps/mail/utils'
import { translate as __ } from '@/platform/translation'

const show = defineModel<boolean>({ required: true })
const { memberId, address } = defineProps<{
  memberId: string
  address: string
}>()
const router = useRouter()
const confirmation = ref('')
const outcomeError = ref('')
const accountDeleted = ref(false)
const convert = useMutation(api.mail.admin.members.convertToGroup)
watch(show, () => {
  if (show.value) {
    confirmation.value = ''
    outcomeError.value = ''
    accountDeleted.value = false
    convert.reset()
  } else if (accountDeleted.value) {
    router.push({ name: 'mail-accounts' })
  }
})
async function convertSubmit() {
  outcomeError.value = ''
  const groupId = address
  const result = await convert.run({ member_id: memberId, confirmation: confirmation.value })
  if (result.success) {
    raiseToast(__('Converted to a group. Suite user and Drive files were preserved.'))
    router.push({ name: 'mail-group', params: { groupId } })
    return
  }
  accountDeleted.value = result.status === 'Deleted'
  outcomeError.value = result.error || __('Deletion failed. Retry before reusing the address.')
}
</script>
