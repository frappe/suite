<template>
  <div v-if="userSettings.data" class="flex flex-col gap-5">
    <h2 class="text-base-semibold text-ink-gray-8">{{ __('Connection') }}</h2>
    <FormControl
      :model-value="userSettings.data.server_url"
      :label="__('Server URL')"
      variant="outline"
      disabled
      :placeholder="__('Not configured')"
      :description="__('The mail server this account connects to. Set by your administrator.')"
    />
    <FormControl
      v-model="username"
      :label="__('Username')"
      variant="outline"
      :placeholder="__('user@example.com')"
    />
    <FormControl
      v-model="appPassword"
      type="password"
      :label="__('App password')"
      variant="outline"
      :placeholder="hasPassword ? __('Leave blank to keep unchanged') : ''"
      :description="__('Used to connect to your account.')"
    />

    <h2 class="text-base-semibold text-ink-gray-8">{{ __('Recovery') }}</h2>
    <FormControl
      v-model="backupEmail"
      :label="__('Backup email address')"
      variant="outline"
      :description="__(`We’ll contact you here if there’s an issue with your main account.`)"
    />

    <ErrorMessage :message="reauthOpen ? undefined : saveSettings.error?.message" />
    <Button
      class="self-end"
      :label="__('Save')"
      variant="solid"
      :loading="saveSettings.isPending"
      :disabled="isNotDirty"
      @click="() => save()"
    />
  </div>
  <ReauthDialog
    v-model:open="reauthOpen"
    keeps-page
    :enrolled="!!security.data?.enrolled"
    :has-passkey="!!security.data?.passkey_supported && !!security.data.credentials.length"
    :has-authenticator="!!security.data?.totp_enabled"
    @verified="save"
  />
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useMutation, useQuery, type InputOf } from '@/api'
import { raiseToast } from '@/apps/mail/utils'
import ReauthDialog from '@/platform/settings/ReauthDialog.vue'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const emit = defineEmits<{ saved: [] }>()

const userSettings = useQuery(api.mail.settings.credentials)
const security = useQuery(api.suite.security.getStatus)
const reauthOpen = ref(false)

const username = ref('')
const appPassword = ref('')
const backupEmail = ref('')
const hasPassword = ref(false)

watch(
  () => userSettings.data,
  (doc) => {
    if (!doc) return
    username.value = doc.username ?? ''
    backupEmail.value = doc.backup_email ?? ''
    hasPassword.value = doc.has_password
    appPassword.value = ''
  },
  { immediate: true },
)

const isNotDirty = computed(
  () =>
    username.value === (userSettings.data?.username ?? '') &&
    backupEmail.value === (userSettings.data?.backup_email ?? '') &&
    appPassword.value === '',
)

const saveSettings = useMutation(api.mail.settings.updateCredentials, { silent: true })
async function save() {
  const credentials: InputOf<typeof api.mail.settings.updateCredentials> = {
    username: username.value || null,
    backup_email: backupEmail.value || null,
  }
  if (appPassword.value) credentials.app_password = appPassword.value
  try {
    await saveSettings.run(credentials)
  } catch (error) {
    reauthOpen.value = error instanceof TransportError && error.type === 'FreshProofRequired'
    return
  }
  appPassword.value = ''
  raiseToast(__('Login details updated'))
  await userSettings.refetch()
  emit('saved')
}
</script>
