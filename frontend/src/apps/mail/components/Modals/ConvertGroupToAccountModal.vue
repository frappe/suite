<template>
  <Dialog
    v-model:open="show"
    :dismissible="!convert.isPending"
    :show-close-button="!convert.isPending"
    v-bind="{
      title: __('Convert to account'),
      icon: 'lucide-alert-triangle',
      theme: 'amber' as const,
      actions: outcome
        ? []
        : [
            {
              label: __('Convert to account'),
              variant: 'solid' as const,
              theme: 'red' as const,
              loading: convert.isPending,
              onClick: convertSubmit,
            },
          ],
    }"
  >
    <template #default>
      <div v-if="outcome?.temporary_password" class="space-y-4">
        <p class="text-base text-ink-gray-7">
          {{
            __(
              'Share this temporary password privately with the new user. It is shown once, expires after seven days, and cannot be used by Mail clients. The user must change it before normal access.',
            )
          }}
        </p>
        <FormControl
          :value="outcome.temporary_password"
          readonly
          :label="__('Temporary password')"
        />
        <Button :label="__('I have saved it securely')" @click="show = false" />
      </div>
      <div v-else-if="outcome" class="space-y-4">
        <ErrorMessage :message="outcome.error || __('Account setup failed.')" />
        <p class="text-base text-ink-gray-7">
          {{ __('The group was deleted. Retry the account from Invitations.') }}
        </p>
      </div>
      <div v-else class="space-y-4">
        <p class="text-base text-ink-gray-7">
          {{
            __(
              'The group and its mail are deleted, and its members lose access. A user is created with the same email addresses, as a Member with a temporary password.',
            )
          }}
        </p>
        <p class="text-base text-ink-gray-7">
          {{
            __(
              'Mail is not moved to the new account. Back up the mail you need first, then import it afterwards.',
            )
          }}
        </p>
        <div class="grid grid-cols-2 gap-3">
          <FormControl v-model="firstName" :label="__('First name')" />
          <FormControl v-model="lastName" :label="__('Last name')" />
        </div>
        <ErrorMessage :message="nameError || convert.error?.message" />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api, useMutation, type OutputOf } from '@/api'
import { translate as __ } from '@/platform/translation'

const show = defineModel<boolean>({ required: true })
const { groupId } = defineProps<{
  groupId: string
}>()
const router = useRouter()
const firstName = ref('')
const lastName = ref('')
const nameError = ref('')
const outcome = ref<OutputOf<typeof api.mail.admin.groups.convertToAccount>>()
const convert = useMutation(api.mail.admin.groups.convertToAccount)
watch(show, () => {
  if (show.value) {
    firstName.value = ''
    lastName.value = ''
    nameError.value = ''
    outcome.value = undefined
    convert.reset()
  } else if (outcome.value?.success) {
    router.push({ name: 'mail-account', params: { accountId: outcome.value.user } })
  } else if (outcome.value) {
    router.push({ name: 'admin-invitations' })
  }
})
async function convertSubmit() {
  nameError.value = ''
  if (!firstName.value.trim()) {
    nameError.value = __('Enter a first name to create the account right away.')
    return
  }
  outcome.value = await convert.run({
    group_id: groupId,
    first_name: firstName.value.trim(),
    last_name: lastName.value.trim() || null,
  })
}
</script>
