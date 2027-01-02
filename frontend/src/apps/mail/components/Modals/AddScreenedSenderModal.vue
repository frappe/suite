<template>
  <AdaptiveDialog
    v-model:open="show"
    v-bind="{
      title: __('Screen a sender'),
      actions: [
        {
          label: __('Add'),
          variant: 'solid' as const,
          disabled: !canAdd,
          loading: screenEmailAddress.isPending,
          onClick: screenEmailAddressSubmit,
        },
      ],
    }"
  >
    <template #default>
      <div class="space-y-4">
        <FormControl
          v-model="email"
          type="text"
          variant="outline"
          :label="__('Email address or domain')"
          :placeholder="__('john@example.com or @example.com')"
          :error="emailError"
          @keydown.enter="canAdd && screenEmailAddressSubmit()"
        />
        <FormControl
          v-model="action"
          type="select"
          variant="outline"
          :label="__('Action')"
          :options="ACTION_OPTIONS"
        />
      </div>
    </template>
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { FormControl } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useMutation, type InputOf } from '@/api'
import { userStore } from '@/apps/mail/stores/user'
import type { ScreenedAddress, ScreeningAction } from '@/apps/mail/types'
import { isEmailOrDomain, raiseToast } from '@/apps/mail/utils'
import { failureLine } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

const show = defineModel<boolean>({ required: true })
const store = userStore()
const { screenedAddresses } = store
const email = ref('')
const action = ref<ScreeningAction>('Spam')

const ACTION_OPTIONS = [
  {
    label: __('Accept'),
    value: 'Accepted',
  },
  {
    label: __('Block'),
    value: 'Spam',
  },
]

const normalizeScreenedValue = (value: string) => {
  const trimmed = value.trim()
  return trimmed.startsWith('@') ? '@' + trimmed.slice(1).toLowerCase() : trimmed
}
const isAlreadyScreened = computed(() =>
  (screenedAddresses.data ?? []).some(
    (a: ScreenedAddress) => a.email === normalizeScreenedValue(email.value),
  ),
)
const canAdd = computed(() => isEmailOrDomain(email.value) && !isAlreadyScreened.value)
const screenEmailAddress = useMutation(api.mail.screening.setAddress, { silent: true })
const emailError = computed(() => {
  if (isAlreadyScreened.value) {
    return __('This sender is already screened.')
  }

  return failureLine(screenEmailAddress.error)
})
watch(email, () => screenEmailAddress.reset())
async function screenEmailAddressSubmit() {
  const input: InputOf<typeof api.mail.screening.setAddress> = {
    account: store.accountId,
    email: email.value,
    action: action.value,
  }
  await screenEmailAddress.run(input)
  raiseToast(__('Sender screened'))
  show.value = false
}

watch(show, (open) => {
  if (open) {
    email.value = ''
    action.value = 'Spam'
  }
})
</script>
