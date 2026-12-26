<template>
  <form class="space-y-4" @submit.prevent="changePassword">
    <input
      type="text"
      name="username"
      autocomplete="username"
      tabindex="-1"
      aria-hidden="true"
      :value="email"
      readonly
      class="pointer-events-none absolute h-0 w-0 opacity-0"
    />
    <FormControl
      v-model="currentPassword"
      type="password"
      name="current-password"
      autocomplete="current-password"
      :label="__('Current password')"
      variant="outline"
      placeholder="••••••••"
    />
    <FormControl
      v-model="newPassword"
      type="password"
      name="new-password"
      autocomplete="new-password"
      :label="__('New password')"
      variant="outline"
      placeholder="••••••••"
    />
    <FormControl
      v-model="confirmPassword"
      type="password"
      name="confirm-password"
      autocomplete="new-password"
      :label="__('Confirm new password')"
      variant="outline"
      placeholder="••••••••"
    />
    <ErrorMessage :message="passwordError" />
  </form>
  <SettingsDialogActions>
    <Button
      :label="__('Save')"
      variant="solid"
      :size="phonePage ? 'md' : 'sm'"
      :disabled="isSaveBlocked"
      :loading="updatePassword.isPending"
      @click="changePassword"
    />
  </SettingsDialogActions>
  <ReauthDialog
    v-model:open="reauthOpen"
    enrolled
    keeps-page
    :has-passkey="!!security.data?.passkey_supported && !!security.data.credentials.length"
    :has-authenticator="!!security.data?.totp_enabled"
    @verified="changePassword"
  />
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormControl, toast } from 'frappe-ui'
import { computed, inject, ref } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { useSession } from '@/platform/session'
import ReauthDialog from '@/platform/settings/ReauthDialog.vue'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'
import { SETTINGS_PHONE_PAGE } from '@/shell/settings/settings'

const emit = defineEmits<{ saved: [] }>()

const phonePage = inject(SETTINGS_PHONE_PAGE, false)
const session = useSession()
const email = computed(() => session.user.value?.email ?? '')
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')

const updatePassword = useMutation(api.suite.account.changePassword, { silent: true })
const security = useQuery(api.suite.security.getStatus)
const reauthOpen = ref(false)
const isSaveBlocked = computed(
  () =>
    !(currentPassword.value.length && newPassword.value.length) ||
    confirmPassword.value !== newPassword.value,
)
const passwordError = computed(() => {
  if (confirmPassword.value && confirmPassword.value !== newPassword.value)
    return __('Passwords do not match')
  const error: unknown = updatePassword.error
  if (needsReauth(error)) return undefined
  return error instanceof Error ? error : undefined
})

function needsReauth(error: unknown) {
  return error instanceof TransportError && error.type === 'FreshProofRequired'
}

async function changePassword() {
  if (isSaveBlocked.value) return
  try {
    await updatePassword.run({
      old_password: currentPassword.value,
      new_password: newPassword.value,
    })
  } catch (error) {
    reauthOpen.value = needsReauth(error)
    return
  }
  emit('saved')
  toast.success(__('Password updated'))
}
</script>
